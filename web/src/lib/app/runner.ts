/**
 * Route state machine (), run in the page. Every step reads its inputs again (exchange status, wallet
 * status, escrow bitmap) and writes the record before it moves on, so a reload resumes where the record stands. Leg B
 * never starts before the W1 and W2 thresholds: checked here on fresh wallet status, and again inside the
 * wallet worker before it signs anything.
 */
import { openWallet, getKeystore, type WalletHandle } from "@/engine/client";
import type { MoneroLabel } from "@/engine/keys";
import type { WalletStatus } from "@/engine/protocol";
import type { RouteState } from "../data/types";
import { keccak256 } from "viem";
import { moneroNode, rpcCall, type RuntimeConfig } from "../runtime";
import { createOnA, ExchangeMismatch, quote, status as exchangeStatus, verifyOnB, type OrderRequest } from "./exchange";
import { legARefundSettled, legBRefundBack, openLeg, type LegIo } from "./legs";
import { executedTxs, headBlock, usedIndices } from "./escrow";
import { SPLIT_RESERVE, legBDelay, splitAmounts, splitDelay, assignW2, viaEscrow, w2Floor } from "./planner";
import { submitBundle } from "./relayer";
import { syncInto } from "./merge";
import { forwardPlan, hopForwardFee, hopPaid, orderAmount } from "./routing";
import { KEEP_OPEN_EVERY_MS, moneyInFlight, seenByExchange } from "./inflight";
import { routesDb } from "./store";
import type { AppRoute, Hex, PendingOrder, W2Plan } from "./types";

const TERMINAL: RouteState[] = ["DONE", "LEG_A_REFUNDED"];
const POLL_MS = 10_000;
const SYNC_EVERY_MS = 20_000;
/** A wallet call with no progress for this long is treated as lost (a dropped node connection can leave it pending). */
const STALL_MS = 180_000;
/**
 * Before a wallet's first progress event the limit is longer: the first sync fast-forwards block ids to the restore
 * height (a few hundred node calls) and reports no progress while it does. Cutting it at STALL_MS restarted the
 * fast-forward from the start, again and again, on a slow node.
 */
const FIRST_SYNC_MS = 20 * 60_000;

/** Reject `p` once `lastProgress()` is older than `limit`, so the slot closes and a later tick opens it again. */
function stallGuard<T>(p: Promise<T>, lastProgress: () => number, limit = STALL_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      if (Date.now() - lastProgress() > limit) {
        clearInterval(t);
        reject(new Error("Reconnecting to the Monero node"));
      }
    }, 15_000);
    p.then(
      (v) => {
        clearInterval(t);
        resolve(v);
      },
      (e) => {
        clearInterval(t);
        reject(e);
      },
    );
  });
}

export interface WalletView {
  label: MoneroLabel;
  phase: "opening" | "syncing" | "ready" | "closed" | "error";
  pct: number | null;
  status: WalletStatus | null;
  error: string | null;
}

interface Slot extends WalletView {
  handle: WalletHandle | null;
  stop: boolean;
}

export function log(r: AppRoute, msg: string, state: RouteState = r.state) {
  r.log.push({ t: Date.now(), state, msg });
}

function move(r: AppRoute, state: RouteState, msg: string) {
  r.state = state;
  log(r, msg, state);
}

/** Host B reads after an outage wait 20 s, 40 s, 80 s and so on, up to 10 minutes. */
type Commit = () => Promise<void>;

/** A write that lost to another writer: the record moved on, so this tick's work is dropped and the next one rereads. */
class Dropped extends Error {}
/** Stops the route with a message; nothing further runs for it automatically. */
class Halt extends Error {}

const minConf = (s: WalletStatus | null) => (s && s.incoming.length ? Math.min(...s.incoming.map((i) => i.confirmations)) : 0);
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

export class Runner {
  private slots = new Map<string, Slot>();
  private busy = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  unlocked = false;
  /** True while a route of this browser has money in flight and the runner keeps the seed unlocked (inflight.ts). */
  keptOpen = false;
  private keptAt = 0;

  constructor(private cfg: RuntimeConfig) {}

  private lockListeners = new Set<() => void>();
  /** Called when the keystore was found locked after being unlocked (the 15 minute auto-lock). */
  onLock(cb: () => void) {
    this.lockListeners.add(cb);
    return () => this.lockListeners.delete(cb);
  }

  onChange(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private changed() {
    this.listeners.forEach((cb) => cb());
  }

  wallets(routeId: string): WalletView[] {
    return [...this.slots.entries()]
      .filter(([k]) => k.startsWith(routeId + ":"))
      .map(([, s]) => ({ label: s.label, phase: s.phase, pct: s.pct, status: s.status, error: s.error }));
  }

  start() {
    if (this.timer) return;
    const run = () => void this.tickAll();
    this.timer = setInterval(run, POLL_MS);
    run();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.closeAll();
  }

  /** Ends every wallet worker, and with it the spend keys they hold (L5); they open again after an unlock. */
  closeAll() {
    for (const s of this.slots.values()) {
      s.stop = true;
      s.handle?.terminate();
    }
    this.slots.clear();
  }

  async tickAll() {
    const ks = await getKeystore();
    const was = this.unlocked;
    this.unlocked = (await ks.status()).unlocked;
    // The auto-lock (M2) fires inside the keystore: tell the page, which reads its records again (M6).
    if (was && !this.unlocked) {
      this.closeAll();
      this.lockListeners.forEach((cb) => cb());
    }
    const routes = await routesDb.list();
    // Money in flight: re-arm the auto-lock so the route is not left waiting for an unlock (inflight.ts). A locked
    // keystore ignores this, so an explicit Lock still holds.
    this.keptOpen = this.unlocked && routes.some(moneyInFlight);
    if (this.keptOpen && Date.now() - this.keptAt >= KEEP_OPEN_EVERY_MS) {
      this.keptAt = Date.now();
      await ks.keepOpen().catch(() => {});
    }
    await Promise.all(routes.filter((r) => !TERMINAL.includes(r.state) && !r.halted).map((r) => this.tickOne(r.id)));
    this.changed();
  }

  private async tickOne(id: string) {
    if (this.busy.has(id)) return;
    this.busy.add(id);
    try {
      const r = await routesDb.get(id);
      if (!r) return;
      let base = structuredClone(r);
      // Writes go through as patches onto the stored record (M3); mid-step commits keep an opened order on record.
      const commit: Commit = async () => {
        const stored = await routesDb.commit(base, r);
        if (!stored) throw new Dropped("record moved on");
        syncInto(r as unknown as Record<string, unknown>, stored as unknown as Record<string, unknown>);
        base = structuredClone(stored);
      };
      try {
        // Cleared before the step, so an error a step records and returns on (a host B read that failed) stays on the
        // card instead of being wiped as the step returns (mainnet route 1: a status mismatch showed nothing).
        r.error = null;
        await this.step(r, commit);
      } catch (e) {
        if (e instanceof Dropped) return;
        if (e instanceof ExchangeMismatch || e instanceof Halt) {
          r.halted = e.message;
          log(r, `Stopped: ${e.message}`);
        } else r.error = (e as Error).message;
      }
      if (JSON.stringify(r) !== JSON.stringify(base)) await routesDb.commit(base, r);
    } finally {
      this.busy.delete(id);
    }
  }

  // ---------- Monero wallets: one worker each, synced in the background ----------

  private wallet(r: AppRoute, label: MoneroLabel): Slot | null {
    const key = `${r.id}:${label}`;
    let s = this.slots.get(key);
    if (s) return s;
    if (!this.unlocked) return null;
    s = { label, phase: "opening", pct: null, status: null, error: null, handle: null, stop: false };
    this.slots.set(key, s);
    const slot = s;
    void (async () => {
      try {
        slot.handle = await openWallet({
          index: r.index,
          label,
          address: r.monero[label]!,
          restoreHeight: r.restoreHeight,
          node: moneroNode(this.cfg),
          network: r.network,
        });
        let progress = Date.now();
        let moved = false;
        slot.handle.on("sync", (d) => {
          progress = Date.now();
          moved = true;
          slot.pct = (d as { pct: number }).pct;
          this.changed();
        });
        slot.phase = "syncing";
        this.changed();
        while (!slot.stop) {
          progress = Date.now();
          await stallGuard(slot.handle.sync(), () => progress, moved ? STALL_MS : FIRST_SYNC_MS);
          const asked = Date.now();
          slot.status = await stallGuard(slot.handle.status(), () => asked);
          slot.phase = "ready";
          slot.pct = 1;
          this.changed();
          await new Promise((res) => setTimeout(res, SYNC_EVERY_MS));
        }
      } catch (e) {
        slot.phase = "error";
        slot.error = (e as Error).message;
        this.changed();
        // a later tick opens it again
        setTimeout(() => {
          slot.handle?.terminate();
          if (this.slots.get(key) === slot) this.slots.delete(key);
        }, 30_000);
      }
    })();
    return s;
  }

  private close(r: AppRoute, label: MoneroLabel) {
    const key = `${r.id}:${label}`;
    const s = this.slots.get(key);
    if (!s) return;
    s.stop = true;
    void s.handle?.close().finally(() => s.handle?.terminate());
    s.phase = "closed";
  }

  /** Fresh status of a wallet, read now (not the background loop's last one). */
  private async fresh(r: AppRoute, label: MoneroLabel): Promise<WalletStatus | null> {
    const s = this.wallet(r, label);
    if (!s?.handle || s.phase !== "ready") return null;
    return s.handle.status();
  }

  // ---------- one step ----------

  private async step(r: AppRoute, commit: Commit) {
    const now = Date.now();
    const labels: MoneroLabel[] = ["W1", ...r.w2.map((w) => w.label)];

    // Scheduled routes: the relayer must hold the signed bundle before any money moves.
    for (const e of r.escrows) {
      if (!e.submitted) {
        const head = await headBlock(e.chainId);
        const res = await submitBundle(this.cfg, e, r.signer, r.salt);
        e.submitted = true;
        e.scanFrom = Number(head);
        log(r, `Signed orders handed to the relayer on chain ${e.chainId}: ${res.accepted.map((a) => `#${a.index} after ${a.executeAfter}`).join(", ")}`);
      }
    }

    // Wallets open and sync while the route waits (W2 wallets sync during the W1 wait).
    if (["SIGNED", "LEG_A_OPEN", "LEG_A_HOP", "LEG_A_PAID", "W1_READY"].includes(r.state)) labels.forEach((l) => this.wallet(r, l));
    if (["SPLIT_SENT", "W2_READY", "LEG_B_OPEN"].includes(r.state)) r.w2.filter((w) => !w.done).forEach((w) => this.wallet(r, w.label));

    switch (r.state) {
      case "SIGNED": {
        if (r.plan?.legA.kind === "hop") return this.openHop(r, commit, now);
        const request: OrderRequest = {
          provider: r.plan?.legA.provider ?? "changenow",
          from: `eth@${r.source.chainId}`,
          to: "xmr",
          amount: r.source.amountWei,
          payout: r.monero.W1!,
          refund: r.source.address,
          markupBps: 50,
        };
        // M4: host A once, its answer on record, then host B; an outage retries only the read (legs.ts).
        const leg = await openLeg(r.legAPending, r.legAPending?.request ?? request, this.io(commit, (p) => {
          r.legAPending = p;
          log(r, `Exchange in opened on host A: order ${p.a.orderId}; reading it on host B before any deposit`);
        }), now);
        r.legA = { ...leg, depositTx: null };
        r.legAPending = null;
        move(r, "LEG_A_OPEN", `Exchange in checked on both hosts: order ${leg.orderId}, deposit address ${leg.depositAddress}`);
        return;
      }
      case "LEG_A_HOP":
        return this.hopForward(r, commit, now);
      case "LEG_A_OPEN":
      case "LEG_A_HELD": {
        // Hop pieces: the page sends one deposit per piece; the route moves on once each one is sent. A deposit sent
        // from another wallet straight to the hop order counts once the hop provider reports it (mainnet route 2 finding).
        if (r.hop) {
          for (const p of r.hop) {
            if (p.depositTx || p.depositSeen || !p.order) continue;
            const st = await exchangeStatus(this.cfg, p.order).catch(() => null);
            if (st && seenByExchange(st.status)) {
              p.depositSeen = true;
              log(r, `Hop ${p.j + 1}: the hop provider reports a deposit (${st.status})`);
            }
          }
          if (r.hop.every((p) => p.depositTx || p.depositSeen)) move(r, "LEG_A_HOP", `Every hop deposit sent (${r.hop.length}); waiting for the hop wallets on chain ${r.plan!.legA.hopChain}`);
          return;
        }
        // W1 is the truth: Monero there means leg A paid, whatever an exchange host says.
        const w1slot = this.slots.get(`${r.id}:W1`);
        const w1 = w1slot?.status ?? null;
        if (w1 && w1.incoming.length > 0) {
          r.w1.balance = w1.balance;
          r.refundReported = null;
          return move(r, "LEG_A_PAID", `Monero seen in W1: ${w1.incoming.map((i) => i.hash).join(", ")}`);
        }
        let st;
        try {
          st = await exchangeStatus(this.cfg, r.legA!);
        } catch (e) {
          if (!(e instanceof ExchangeMismatch)) {
            r.error = (e as Error).message;
            return;
          }
          // APP-5 broke after the check: no deposit may go to this address. A deposit already sent is still
          // followed, because W1 is where its Monero lands.
          if (!r.legA!.depositTx) throw e;
          r.error = `The exchange hosts now disagree on this order (${e.fields.join(", ")}). W1 is still watched for your deposit.`;
          return;
        }
        if (st.status !== r.legA!.status) log(r, `Exchange in: ${st.status}`);
        Object.assign(r.legA!, { status: st.status, payinHash: st.payinHash, payoutHash: st.payoutHash, amountOut: st.amountOut });
        if (st.status === "refunded") {
          // M7: host B alone does not end a route as refunded. W1, read to the node's height, must still be empty
          // half an hour after the report (a payout already on its way lands in that time), or the user confirms.
          if (!r.refundReported) {
            r.refundReported = now;
            log(r, "The exchange reports a refund. W1 is watched for half an hour before the route closes; you can also confirm the refund at your source address");
          }
          const view = w1slot && w1 ? { phase: w1slot.phase, incoming: w1.incoming.length, height: w1.height, daemonHeight: w1.daemonHeight } : null;
          if (legARefundSettled(view, r.refundReported, now))
            return move(r, "LEG_A_REFUNDED", "The exchange refunded your deposit to the source address, and W1 received nothing");
          return;
        }
        if (st.status === "hold" && r.state !== "LEG_A_HELD") return move(r, "LEG_A_HELD", "The exchange is holding this order");
        return;
      }
      case "LEG_A_PAID": {
        const w1 = this.slots.get(`${r.id}:W1`)?.status ?? null;
        r.w1.confirmations = minConf(w1);
        if (w1 && r.w1.confirmations >= r.required) {
          r.w1.splitAt = now + splitDelay(r.draft.delay, rand);
          r.nextAt = Math.floor(r.w1.splitAt / 1000);
          return move(r, "W1_READY", `W1 has ${r.w1.confirmations} confirmations; split after a random delay`);
        }
        return;
      }
      case "W1_READY": {
        if (now < (r.w1.splitAt ?? 0)) return;
        const w1 = await this.fresh(r, "W1");
        if (!w1) return;
        r.w1.confirmations = minConf(w1);
        if (r.w1.confirmations < r.required) return; // APP-4, read fresh
        if (w1.outgoing.length) {
          // The split went out before a reload cut the record short: take it from the wallet.
          const tx = w1.outgoing[0];
          for (const w of r.w2) w.amount ??= null;
          r.w1.splitHash = tx.hash;
          r.w1.splitFee = tx.fee;
          r.nextAt = null;
          return move(r, "SPLIT_SENT", `Split found in W1 after a reload: ${tx.hash}`);
        }
        const unlocked = BigInt(w1.unlocked);
        if (unlocked <= SPLIT_RESERVE) return;
        const assignment = assignW2(r.draft);
        // Each W2 exchanges on its own: its part keeps above the exchange's minimum read now (planner w2Floor). The split
        // waits for the quotes rather than risk a W2 the exchange refuses (mainnet route 2, W2a).
        const floors = new Map<string, bigint>();
        for (const d of r.draft.destinations) {
          const provider = r.w2.find((w) => w.destinationId === d.id)?.provider ?? "changenow";
          const q = await quote(this.cfg, provider, "xmr", `eth@${d.chainId}`, unlocked.toString()).catch(() => null);
          if (!q) {
            r.error = "Waiting for an exchange quote before the split.";
            return;
          }
          floors.set(d.id, w2Floor(BigInt(q.min)));
        }
        const amounts = splitAmounts(unlocked, assignment, r.draft.destinations, SPLIT_RESERVE, rand, floors);
        const outputs = r.w2.map((w) => ({ address: r.monero[w.label]!, amount: amounts.get(w.label)!.toString() }));
        const handle = this.slots.get(`${r.id}:W1`)!.handle!;
        const tx = await handle.split({ outputs, minConfirmations: r.required });
        r.w2.forEach((w) => (w.amount = amounts.get(w.label)!.toString()));
        r.w1.splitHash = tx.hash;
        r.w1.splitFee = tx.fee;
        r.nextAt = null;
        return move(r, "SPLIT_SENT", `Split sent: ${tx.hash}, ${outputs.length} outputs`);
      }
      case "SPLIT_SENT": {
        let ready = 0;
        for (const w of r.w2) {
          const st = this.slots.get(`${r.id}:${w.label}`)?.status ?? null;
          w.confirmations = minConf(st);
          if (st && st.incoming.length && w.confirmations >= r.required) ready++;
        }
        if (ready === r.w2.length) {
          r.w2.forEach((w, i) => (w.legBAt = now + legBDelay(r.draft.delay, r.draft.spread, i, rand)));
          r.nextAt = Math.floor(Math.min(...r.w2.map((w) => w.legBAt!)) / 1000);
          this.close(r, "W1");
          return move(r, "W2_READY", `Every W2 has ${r.required} confirmations; each starts its exchange out after its own delay`);
        }
        return;
      }
      case "W2_READY":
      case "LEG_B_OPEN":
      case "LEG_B_HELD":
      case "LEG_B_REFUNDED": {
        // One W2's host B outage does not hold the others back; a mismatch or a halt stops the route.
        let firstError: Error | null = null;
        for (const w of r.w2) {
          try {
            await this.legB(r, w, now, commit);
          } catch (e) {
            if (e instanceof Dropped || e instanceof ExchangeMismatch || e instanceof Halt) throw e;
            firstError ??= e as Error;
          }
        }
        if (firstError) throw firstError;
        const pending = r.w2.filter((w) => !w.done && w.legBAt);
        r.nextAt = pending.length && !r.w2.some((w) => w.legB) ? Math.floor(Math.min(...pending.map((w) => w.legBAt!)) / 1000) : null;
        if (r.w2.every((w) => w.done)) {
          if (r.escrows.length) return move(r, "SCHEDULED", "Every exchange out paid; the relayer runs the signed orders on their dates");
          move(r, "PAID", "Every exchange out paid the destinations");
          return move(r, "DONE", "Route complete");
        }
        return;
      }
      case "PAID":
        return move(r, r.escrows.length ? "SCHEDULED" : "DONE", r.escrows.length ? "Payouts in the escrow" : "Route complete");
      case "SCHEDULED": {
        let all = true;
        for (const e of r.escrows) {
          // Head first, then the bitmap: every execution up to `head` is in the bitmap, so the log cursor may move
          // to head + 1 whenever no executed order still lacks its transaction.
          const head = await headBlock(e.chainId);
          const used = await usedIndices(e.chainId, e.escrow, e.routeId);
          const from = BigInt(e.scanFrom ?? this.cfg.chains.find((c) => c.id === e.chainId)?.fromBlock ?? 0);
          let txs: Record<number, string> = {};
          if (e.orders.some((o) => used.has(o.order.index) && typeof e.executed[o.order.index] !== "string")) {
            const res = await executedTxs(e.chainId, e.escrow, e.routeId, from, head).catch(() => null);
            if (res) {
              txs = res.txs;
              e.scanFrom = Number(res.next);
            }
          } else if (Number(head) + 1 - (e.scanFrom ?? 0) > 5000) e.scanFrom = Number(head) + 1; // keep the cursor close without a write per tick
          for (const o of e.orders) {
            const i = o.order.index;
            if (used.has(i) && !e.executed[i]) {
              e.executed[i] = txs[i] ?? true;
              log(r, `${o.meaning} executed on chain ${e.chainId}${txs[i] ? `: ${txs[i]}` : ""}`);
            } else if (e.executed[i] === true && txs[i]) {
              e.executed[i] = txs[i];
              log(r, `${o.meaning} transaction: ${txs[i]}`);
            }
            if (!used.has(i)) all = false;
          }
        }
        if (all) return move(r, "DONE", "Every signed order has run");
        return;
      }
    }
  }

  private async legB(r: AppRoute, w: W2Plan, now: number, commit: Commit) {
    if (w.done) return;
    if (!w.legB) {
      if (!w.legBPending) {
        if (!w.legBAt || now < w.legBAt) return;
        const st = await this.fresh(r, w.label);
        if (!st) return;
        w.confirmations = minConf(st);
        if (!st.incoming.length || w.confirmations < r.required || BigInt(st.unlocked) === 0n) return; // APP-4, read fresh
        const d = r.draft.destinations.find((x) => x.id === w.destinationId)!;
        const escrow = viaEscrow(d) ? r.escrows.find((e) => e.chainId === d.chainId) : null;
        const request: OrderRequest = {
          provider: w.provider ?? "changenow",
          from: "xmr",
          to: `eth@${d.chainId}`,
          amount: st.unlocked,
          payout: escrow ? escrow.receiver : d.address,
          refund: r.monero[w.label]!,
          markupBps: 0,
        };
        w.legB = await openLeg(null, request, this.io(commit, (p) => {
          w.legBPending = p;
          log(r, `${w.label}: exchange out opened on host A, order ${p.a.orderId}; reading it on host B`, "LEG_B_OPEN");
        }), now);
      } else {
        w.legB = await openLeg(w.legBPending, w.legBPending.request, this.io(commit, () => {}), now);
      }
      const leg = w.legB;
      const d = r.draft.destinations.find((x) => x.id === w.destinationId)!;
      w.legBPending = null;
      if (r.state === "W2_READY") r.state = "LEG_B_OPEN";
      log(r, `${w.label}: exchange out checked on both hosts, order ${leg.orderId}, pays ${viaEscrow(d) ? "the route's Receiver" : "the destination"} on chain ${d.chainId}`, "LEG_B_OPEN");
      await commit(); // the order is on record before any Monero moves to it
    }
    if (!w.sweepHashes.length) {
      const st = await this.fresh(r, w.label);
      if (!st) return;
      if (st.outgoing.length > (w.outgoingBefore ?? 0)) {
        // Sent before a reload cut the record short: take the hashes from the wallet (only sweeps for this order).
        w.sweepHashes = st.outgoing.slice(w.outgoingBefore ?? 0).map((o) => o.hash);
        log(r, `${w.label}: sweep found in the wallet after a reload, ${w.sweepHashes.join(", ")}`, "LEG_B_OPEN");
        return;
      }
      w.confirmations = minConf(st);
      if (w.confirmations < r.required || BigInt(st.unlocked) === 0n) return; // APP-4, read fresh
      const handle = this.slots.get(`${r.id}:${w.label}`)!.handle!;
      const sent = await handle.sweep({ address: w.legB.depositAddress, minConfirmations: r.required });
      w.sweepHashes = sent.hashes;
      log(r, `${w.label}: swept to the exchange, ${sent.hashes.join(", ")}`, "LEG_B_OPEN");
      return;
    }
    let st;
    try {
      st = await exchangeStatus(this.cfg, w.legB);
    } catch (e) {
      r.error = (e as Error).message;
      return;
    }
    if (st.status !== w.legB.status) log(r, `${w.label}: exchange out ${st.status}${st.payoutHash ? `, payout ${st.payoutHash}` : ""}`);
    Object.assign(w.legB, { status: st.status, payinHash: st.payinHash, payoutHash: st.payoutHash, amountOut: st.amountOut });
    if (st.status === "finished") {
      w.done = true;
      this.close(r, w.label);
    } else if (st.status === "hold") {
      if (r.state !== "LEG_B_HELD") r.state = "LEG_B_HELD";
    } else if (st.status === "refunded") {
      // M7: only the Monero back in W2 ends this exchange out; then one new order is opened for it.
      if (r.state !== "LEG_B_REFUNDED") {
        r.state = "LEG_B_REFUNDED";
        log(r, `${w.label}: the exchange reports a refund; waiting for the Monero to come back to ${w.label}`);
      }
      const back = await this.fresh(r, w.label);
      if (back && legBRefundBack({ balance: back.balance, incoming: back.incoming.length }, w.refunds ?? 0)) {
        if ((w.refunds ?? 0) >= 1) throw new Halt(`The exchange refunded ${w.label} twice. The Monero stays in ${w.label}; no new order is opened.`);
        w.refunds = (w.refunds ?? 0) + 1;
        w.legB = null;
        w.sweepHashes = [];
        w.outgoingBefore = back.outgoing.length;
        w.legBAt = now;
        r.state = "LEG_B_OPEN";
        log(r, `${w.label}: the Monero is back in ${w.label}; a new exchange out opens for it`);
      }
    }
  }

  /** Exchange calls for `openLeg` (legs.ts): `keep` puts host A's answer on the record and writes it first (M4). */
  /**
   * Leg A through the hop, step 1: one hop order per piece, from the source chain to hop wallet j on the
   * hop chain, refund to the source. Each passes APP-5 like any order; the page then sends one deposit per piece.
   */
  private async openHop(r: AppRoute, commit: Commit, now: number) {
    const plan = r.plan!.legA;
    if (!plan.hopChain || !plan.hopProvider) throw new Error("This route's hop has no chain on record.");
    if (!r.hop) {
      const { addresses } = await (await getKeystore()).hopWallets({ index: r.index, pieces: plan.pieces.length });
      r.hop = plan.pieces.map((amountIn, j) => ({ j, wallet: addresses[j], amountIn, order: null, pending: null, depositTx: null, received: null, x: null, xPending: null, forwardRaw: null, forwardTx: null, forwarded: false }));
      await commit();
    }
    for (const p of r.hop) {
      if (p.order) continue;
      const request: OrderRequest = {
        provider: plan.hopProvider,
        from: `eth@${r.source.chainId}`,
        to: `eth@${plan.hopChain}`,
        amount: p.amountIn,
        payout: p.wallet,
        refund: r.source.address,
        markupBps: 0,
      };
      p.order = await openLeg(p.pending, p.pending?.request ?? request, this.io(commit, (q) => {
        p.pending = q;
        log(r, `Hop ${p.j + 1} of ${r.hop!.length}: order ${q.a.orderId} opened on host A; reading it on host B before any deposit`);
      }), now);
      p.pending = null;
      log(r, `Hop ${p.j + 1} of ${r.hop.length}: checked on both hosts, deposit address ${p.order.depositAddress}`);
      await commit();
    }
    move(r, "LEG_A_OPEN", `Hop orders checked on both hosts: ${r.hop.length}`);
  }

  /**
   * Leg A through the hop, steps 3 and 4: when hop wallet j holds the hop's payout, open the exchange order for the
   * balance less the forward's gas (payout W1, refund the hop wallet), check it on both hosts, then sign and send the
   * forward. The signed forward is kept before it is broadcast, so a reload sends the same transaction again.
   */
  private async hopForward(r: AppRoute, commit: Commit, now: number) {
    const plan = r.plan!.legA;
    const chainId = plan.hopChain!;
    for (const p of r.hop ?? []) {
      if (p.forwarded) continue;
      if (!p.x) {
        if (!p.xPending) {
          const balance = BigInt((await rpcCall(chainId, "eth_getBalance", [p.wallet, "latest"])) as string);
          if (balance === 0n) continue;
          const fwd = forwardPlan(balance, BigInt((await rpcCall(chainId, "eth_gasPrice")) as string));
          if (!fwd) {
            r.error = `Hop ${p.j + 1}: the hop wallet holds less than the gas to forward it.`;
            continue;
          }
          const amount = orderAmount(fwd.value);
          if (amount === 0n) {
            r.error = `Hop ${p.j + 1}: the hop wallet holds less than the gas to forward it.`;
            continue;
          }
          p.received = balance.toString();
          const request: OrderRequest = { provider: plan.provider, from: `eth@${chainId}`, to: "xmr", amount: amount.toString(), payout: r.monero.W1!, refund: p.wallet, markupBps: 50 };
          p.x = await openLeg(null, request, this.io(commit, (q) => {
            p.xPending = q;
            log(r, `Hop ${p.j + 1}: hop wallet received ${balance} wei; exchange order ${q.a.orderId} opened on host A`);
          }), now);
        } else {
          p.x = await openLeg(p.xPending, p.xPending.request, this.io(commit, () => {}), now);
        }
        p.xPending = null;
        log(r, `Hop ${p.j + 1}: exchange order ${p.x.orderId} checked on both hosts, deposit address ${p.x.depositAddress}`);
        await commit(); // the order is on record before the hop wallet signs anything
      }
      const x = p.x;
      // Signs the forward with the hop chain's numbers now; a refused one is replaced in place (the merge keeps a stored
      // forward against a writer that clears it, so it is never cleared, only signed again for the same nonce).
      const signForward = async (): Promise<boolean> => {
        const gasPrice = BigInt((await rpcCall(chainId, "eth_gasPrice")) as string);
        const nonce = Number(BigInt((await rpcCall(chainId, "eth_getTransactionCount", [p.wallet, "pending"])) as string));
        const value = BigInt(x.depositAmount);
        const estimate = BigInt((await rpcCall(chainId, "eth_estimateGas", [{ from: p.wallet, to: x.depositAddress, value: `0x${value.toString(16)}` }])) as string);
        // The fee is the one the order's amount was sized for: what the wallet holds less the order's deposit.
        const fee = hopForwardFee(BigInt(p.received!), value, estimate, gasPrice);
        if (!fee) {
          r.error = `Hop ${p.j + 1}: gas on chain ${chainId} rose above what this forward set aside; it is tried again shortly.`;
          return false;
        }
        const { raw } = await (await getKeystore()).signHopTx({
          index: r.index,
          piece: p.j,
          tx: { chainId, to: x.depositAddress as Hex, value: x.depositAmount, nonce, gas: fee.gas.toString(), maxFeePerGas: fee.maxFeePerGas.toString(), maxPriorityFeePerGas: "0" },
        });
        p.forwardRaw = raw;
        p.forwardTx = keccak256(raw);
        await commit();
        return true;
      };
      if (!p.forwardRaw && !(await signForward())) continue;
      try {
        await rpcCall(chainId, "eth_sendRawTransaction", [p.forwardRaw]);
      } catch (e) {
        const msg = (e as Error).message;
        if (!/known|nonce too low|already/i.test(msg)) {
          r.error = `Hop ${p.j + 1}: the forward did not go out yet (${msg.split("\n")[0]}); it is sent again shortly.`;
          // Refused for its gas or fee: the chain took nothing, so the same nonce is signed again with fresh numbers
          // (mainnet route 2: a forward signed with 21,000 gas was resent unchanged and refused on every tick).
          if (/intrinsic gas|gas too low|base fee|fee cap|underpriced/i.test(msg)) await signForward();
          continue;
        }
      }
      p.forwarded = true;
      r.error = null;
      log(r, `Hop ${p.j + 1}: forwarded ${p.x.depositAmount} wei to the exchange: ${p.forwardTx}`);
      await commit();
    }
    // The exchange orders' own reports, for the record (payout hashes); W1 stays the truth for moving on.
    for (const p of r.hop ?? []) {
      if (!p.forwarded || !p.x || p.x.payoutHash) continue;
      try {
        const st = await exchangeStatus(this.cfg, p.x);
        if (st.status !== p.x.status) log(r, `Hop ${p.j + 1}: exchange ${st.status}`);
        Object.assign(p.x, { status: st.status, payinHash: st.payinHash, payoutHash: st.payoutHash, amountOut: st.amountOut });
      } catch (e) {
        if (e instanceof ExchangeMismatch) r.error = `The exchange hosts now disagree on hop ${p.j + 1} (${e.fields.join(", ")}). W1 is still watched.`;
      }
    }
    const w1 = this.slots.get(`${r.id}:W1`)?.status ?? null;
    if (r.hop && w1 && hopPaid(r.hop, w1.incoming.length)) {
      r.w1.balance = w1.balance;
      move(r, "LEG_A_PAID", `Monero seen in W1 from every hop piece: ${w1.incoming.map((i) => i.hash).join(", ")}`);
    }
  }

  private io(commit: Commit, put: (p: PendingOrder) => void): LegIo {
    return {
      create: (o) => createOnA(this.cfg, o),
      verify: (o, a) => verifyOnB(this.cfg, o, a),
      keep: async (p) => {
        put(p);
        await commit();
      },
    };
  }
}
