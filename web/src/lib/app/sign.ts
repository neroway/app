/**
 * DRAFT to SIGNED: check the draft, take the next route index, derive its public values in the keystore, read
 * the Monero height (restore height of every wallet), quote both legs, sign the escrow orders of scheduled and stock
 * destinations under the deployed domain, and store the record. The runner takes it from there.
 */
import { formatEther, isAddress, parseEther } from "viem";
import { getKeystore } from "@/engine/client";
import type { MoneroLabel } from "@/engine/keys";
import type { RouteDraft } from "../data/types";
import { chainOf, moneroHeight, rpcCall, type RuntimeConfig } from "../runtime";
import { providersOf, quote } from "./exchange";
import { receiverEvidence, receiverOf, routeIdOf } from "./escrow";
import { checkEscrow, receiverLocal } from "./pins";
import { routeMinutes } from "./eta";
import { routeLimits } from "./price";
import { ethUsd } from "./price.browser";
import { w1Recent } from "./w1check.browser";
import { assignW2, checkShares, fallbackFor, maxSplit, MIN_ROUTE_WEI, planOrders, viaEscrow, w2Floor, xmrAtLegB, xmrNominalAtLegB } from "./planner";
import { forwardWei, planLeg, routeCost, type LegBounds, type QuoteFn, ORDER_WEI_STEP } from "./routing";
import { routesDb } from "./store";
import type { AppRoute, EscrowPlan, Hex, RoutePlan } from "./types";

/** Indices tried before signing gives up (each skip is one used index found on chain). */
const MAX_SKIPS = 50;

/** One escrow order as the user sees it before signing. */
export interface OrderReview {
  chainId: number;
  escrow: Hex;
  meaning: string;
  recipient: Hex;
  /** Wei, or "all" for a sweep or a rescue of the whole balance. */
  amount: string;
  relayerFee: string;
  notBefore: number;
}

/** What the whole route costs, as the user sees it before signing: ETH in against the ETH the destinations get. */
export interface CostReview {
  inWei: string;
  outWei: string;
  costWei: string;
  bps: number;
  /** From the deposit to the last destination paid (eta.ts). */
  minutes: [number, number];
}

/** One quote through host A for the leg planner; a host error or an unserved pair counts as no quote. */
function quoter(cfg: RuntimeConfig): QuoteFn {
  return async (provider, from, to, amount) => {
    const q = await quote(cfg, provider, from, to, amount.toString());
    return { amountOut: BigInt(q.amountOut), min: BigInt(q.min), max: BigInt(q.max) };
  };
}

const ethText = (wei: bigint) => `${Number(wei) / 1e18} ETH`;

/** Why no exchange option fits, from the quotes that came back. */
function noOption(bounds: LegBounds | null, amountWei: bigint): Error {
  if (bounds && amountWei < bounds.min) return new Error(`The exchange takes at least ${ethText(bounds.min)}.`);
  if (bounds && bounds.max > 0n && amountWei > bounds.max) return new Error(`The exchange takes at most ${ethText(bounds.max)} per route.`);
  return new Error("No exchange quoted this route. Nothing was signed; try again in a minute.");
}

/** The user stopped at the order review; nothing was signed or stored. */
export class SignStopped extends Error {
  constructor() {
    super("Nothing was signed.");
    this.name = "SignStopped";
  }
}

const ZERO_SALT = `0x${"0".repeat(64)}` as Hex;
const MAX_UINT = 2n ** 256n - 1n;

export interface SignOptions {
  /**
   * Sees every escrow order (recipient, amount, fee, chain, escrow, time) before any is signed and before a route index
   * is taken; false stops signing with SignStopped.
   */
  review?: (orders: OrderReview[], cost: CostReview) => Promise<boolean>;
  /** A short line on what signing waits for, for the page to show. */
  onStep?: (step: string) => void;
}

export async function signRoute(cfg: RuntimeConfig, draft: RouteDraft, source: Hex, opts: SignOptions = {}): Promise<AppRoute> {
  const { review, onStep } = opts;
  checkShares(draft.destinations);
  for (const d of draft.destinations) {
    if (!isAddress(d.address)) throw new Error("Each destination needs a full 0x address.");
    chainOf(cfg, d.chainId);
  }
  chainOf(cfg, draft.sourceChain);
  if (draft.sourceAsset !== "ETH") throw new Error("Routes start from ETH on this network for now.");
  // an empty fallback is the first escrow destination on each chain, never the source address.
  if (draft.fallback && !isAddress(draft.fallback)) throw new Error("The fallback address is not a full 0x address.");
  let amountWei: bigint;
  try {
    amountWei = parseEther(draft.amount);
  } catch {
    throw new Error("Enter the amount as a number, for example 0.5.");
  }
  if (amountWei <= 0n) throw new Error("Enter an amount above zero.");
  if (amountWei < MIN_ROUTE_WEI) throw new Error(`Routes start at ${formatEther(MIN_ROUTE_WEI)} ETH.`);
  // exchanges carry amounts with 15 significant digits, so the route amount keeps to 8 decimals of ETH
  if (amountWei % ORDER_WEI_STEP !== 0n) throw new Error("Use at most 8 decimals for the amount.");
  // A small route goes through fewer W2 wallets than asked, so each extra exchange fee stays within 1 % (maxSplit). The
  // record keeps the split used: the runner assigns the W2 wallets from it again at the split.
  draft = { ...draft, split: Math.min(draft.split, maxSplit(amountWei)) as RouteDraft["split"] };
  // L3: the dollar value picks the confirmation count and holds the $100,000 cap in the browser.
  const limits = routeLimits(amountWei, await ethUsd(cfg), cfg.monero);

  const assignment = assignW2(draft);
  const labels: MoneroLabel[] = ["W1", ...assignment.map((a) => a.label)];
  const network = cfg.monero.network;

  // Quotes first: nothing is stored or signed if no exchange takes this amount. Every provider is asked for
  // each leg, and on a chain the hop serves also the hop through its chain; the most delivered wins.
  const providers = providersOf(cfg);
  const q = quoter(cfg);
  const hopRule = cfg.exchange?.hop && cfg.exchange.hop.chains.includes(draft.sourceChain) ? cfg.exchange.hop : null;
  let hopForwardWei = 0n;
  let hop = hopRule;
  if (hopRule) {
    try {
      hopForwardWei = forwardWei(BigInt((await rpcCall(hopRule.via, "eth_gasPrice")) as string));
    } catch {
      hop = null; // without the hop chain's gas price the forward cannot be sized, so only direct quotes count
    }
  }
  const legA = await planLeg({ dir: "in", chainId: draft.sourceChain, amountIn: amountWei, usdIn: limits.usd, providers, hop, hopForwardWei }, q);
  if (!legA.best) throw noOption(legA.bounds, amountWei);
  const xmr = legA.best.delivered;

  // Leg B per destination, quoted on what reaches it (never the whole leg A: the split reserve, the rounding and the
  // sweep fees stay behind). Leg B pays out directly in v1, with no hop.
  const legB = new Map<string, { provider: string; expectedWei: bigint; quotedWei: bigint }>();
  for (const d of draft.destinations) {
    const w2Count = assignment.filter((a) => a.destinationId === d.id).length;
    const part = xmrAtLegB(xmr, d.share, w2Count);
    if (part <= 0n) throw new Error(viaEscrow(d) ? "This amount is too small for a scheduled payout or a stock buy. Send more." : "This amount is too small to reach every destination. Send more.");
    const out = await planLeg({ dir: "out", chainId: d.chainId, amountIn: part, usdIn: null, providers }, q);
    if (!out.best) throw new Error("No exchange takes the payout to one of your destinations at this amount. Send more, or use fewer destinations.");
    // Each W2 exchanges on its own, so each must clear the exchange's minimum, with room for it to move before the split
    // (mainnet route 2: the minimum was checked on the whole part, and one W2 of two fell under it).
    const minNow = (await q(out.best.provider, "xmr", `eth@${d.chainId}`, part).catch(() => null))?.min ?? 0n;
    const need = w2Floor((minNow * 115n) / 100n) * BigInt(w2Count);
    if (need > part) {
      const atLeast = Math.ceil(Number(formatEther((amountWei * need * 11n) / (part * 10n))) * 1e4) / 1e4;
      throw new Error(
        w2Count > 1
          ? `To split into ${draft.split} wallets this route needs about ${atLeast} ETH or more. Send more, or choose a smaller split.`
          : `This amount is too small for the exchange out. Send about ${atLeast} ETH or more.`,
      );
    }
    // The review quotes the amount before the 2-digit rounding, with the provider just picked.
    const nominal = xmrNominalAtLegB(xmr, d.share, w2Count);
    const quoted = (await q(out.best.provider, "xmr", `eth@${d.chainId}`, nominal).catch(() => null))?.amountOut ?? out.best.delivered;
    legB.set(d.id, { provider: out.best.provider, expectedWei: out.best.delivered, quotedWei: quoted });
  }
  const outWei = [...legB.values()].reduce((s, b) => s + b.quotedWei, 0n);
  const cost = routeCost(amountWei, outWei);
  const plan: RoutePlan = {
    legA: { kind: legA.best.kind, provider: legA.best.provider, pieces: legA.best.pieces.map((p) => p[0].amountIn.toString()), hopChain: legA.best.kind === "hop" && hop ? hop.via : null, hopProvider: legA.best.kind === "hop" && hop ? hop.provider : null, forwardWei: hopForwardWei.toString() },
    outWei: outWei.toString(),
    costBps: cost.bps,
  };

  // Escrow orders are planned and shown before a route index is taken (L4), so stopping here leaves no gap in the
  // indices a restore scans.
  const signedAt = Math.floor(Date.now() / 1000);
  const byChain = new Map<number, RouteDraft["destinations"]>();
  for (const d of draft.destinations.filter(viaEscrow)) byChain.set(d.chainId, [...(byChain.get(d.chainId) ?? []), d]);
  const plans: { chainId: number; escrow: Hex; pin: ReturnType<typeof checkEscrow>; dests: RouteDraft["destinations"]; expectedWei: Map<string, bigint>; relayerFeeWei: bigint; stockFeeWei: bigint | undefined; stockAddress: (s: string) => Hex | null }[] = [];
  for (const [chainId, dests] of byChain) {
    const chain = chainOf(cfg, chainId);
    if (!chain.escrow) throw new Error("Scheduled payouts and stock buys open on this network once its escrow is live.");
    const pin = checkEscrow(chainId, chain.escrow);
    const expectedWei = new Map<string, bigint>();
    for (const d of dests) expectedWei.set(d.id, legB.get(d.id)!.expectedWei);
    plans.push({
      chainId,
      escrow: chain.escrow,
      pin,
      dests,
      expectedWei,
      relayerFeeWei: BigInt(chain.relayerFeeWei),
      stockFeeWei: chain.stockFeeWei ? BigInt(chain.stockFeeWei) : undefined,
      stockAddress: (s) => chain.tokens.find((t) => t.symbol === s && t.kind === "stock")?.address ?? null,
    });
  }
  const planAll = (salt: Hex) => {
    let firstIndex = 0;
    return plans.map((p) => {
      const planned = planOrders({
        salt,
        firstIndex,
        dests: p.dests,
        expectedWei: p.expectedWei,
        tokens: { relayerFeeWei: p.relayerFeeWei, stockFeeWei: p.stockFeeWei, stockAddress: p.stockAddress },
        fallback: fallbackFor(draft.fallback, p.dests),
        signedAt,
      });
      firstIndex += planned.length;
      return { ...p, planned };
    });
  };
  // Every route is reviewed before signing, with or without escrow orders: what the destinations receive, the cost and
  // the time (mainnet trial: a send-only route went straight to signing and showed neither).
  if (review) {
    const shown = planAll(ZERO_SALT).flatMap((p) =>
      p.planned.map((o) => ({
        chainId: p.chainId,
        escrow: p.escrow,
        meaning: o.meaning,
        recipient: o.order.recipient,
        amount: BigInt(o.order.amount) === MAX_UINT ? "all" : o.order.amount,
        relayerFee: o.order.relayerFee,
        notBefore: Number(o.order.notBefore),
      })),
    );
    const minutes = routeMinutes(draft.delay, draft.spread, draft.split, limits.confirmations);
    if (!(await review(shown, { inWei: amountWei.toString(), outWei: outWei.toString(), costWei: cost.wei.toString(), bps: cost.bps, minutes }))) throw new SignStopped();
  }

  const ks = await getKeystore();
  // The counter is a cache: an index with a local record, chain evidence of its Receiver, or a W1 that
  // received or sent in the last two days is skipped. Signing waits for the W1 read and never signs before it passed.
  let index = -1;
  let pub: Awaited<ReturnType<typeof ks.publicRoute>> | null = null;
  for (let tries = 0; tries < MAX_SKIPS && !pub; tries++) {
    const candidate = await routesDb.nextIndex();
    if (await routesDb.has(`r${candidate}`)) continue;
    const p = await ks.publicRoute({ index: candidate, network, labels });
    if (await receiverEvidence(cfg.chains, routeIdOf(p.signer, p.routeSalt))) continue;
    onStep?.("Checking this route key on the Monero chain");
    let used: boolean;
    try {
      used = await w1Recent(cfg, candidate);
    } catch {
      throw new Error("The Monero chain did not answer the route key check. Nothing was signed; try again in a minute.");
    }
    if (used) continue;
    onStep?.("Signing");
    index = candidate;
    pub = p;
  }
  if (!pub) throw new Error("Could not find a fresh route index for this seed. Try again in a minute.");
  const restoreHeight = await moneroHeight(cfg);
  const routeId = routeIdOf(pub.signer, pub.routeSalt);

  const escrows: EscrowPlan[] = [];
  for (const { chainId, escrow, pin, planned } of planAll(pub.routeSalt)) {
    // L7: on a pinned chain the Receiver is computed here; the chain read must agree with it.
    const read = await receiverOf(chainId, escrow, routeId);
    const receiver = pin ? receiverLocal(pin.escrow, pin.receiverImplementation, routeId) : read;
    if (receiver.toLowerCase() !== read.toLowerCase()) throw new Error("The network reports a different Receiver for this route. Nothing was signed.");
    const domain = { name: "Neroway" as const, version: "1" as const, chainId, verifyingContract: escrow };
    const { signer, signatures } = await ks.signOrders({ index, domain, orders: planned.map((p) => p.order) });
    if (signer.toLowerCase() !== pub.signer.toLowerCase()) throw new Error("route signer mismatch");
    escrows.push({
      chainId,
      escrow,
      routeId,
      receiver,
      orders: planned.map((p, i) => ({ ...p, signature: signatures[i] })),
      submitted: false,
      executed: {},
    });
  }

  const r: AppRoute = {
    id: `r${index}`,
    index,
    createdAt: Date.now(),
    state: "SIGNED",
    draft,
    source: { chainId: draft.sourceChain, address: source, asset: draft.sourceAsset, amountWei: amountWei.toString() },
    signer: pub.signer,
    salt: pub.routeSalt,
    monero: Object.fromEntries(labels.map((l) => [l, pub.monero[l]!.address])),
    network,
    restoreHeight,
    required: limits.confirmations,
    legA: null,
    w1: { confirmations: 0, balance: "0", splitAt: null, splitHash: null, splitFee: null },
    plan,
    w2: assignment.map((a) => ({
      label: a.label,
      destinationId: a.destinationId,
      chainId: a.chainId,
      provider: legB.get(a.destinationId)!.provider,
      amount: null,
      legBAt: null,
      confirmations: 0,
      legB: null,
      sweepHashes: [],
      done: false,
    })),
    escrows,
    log: [],
    nextAt: null,
    error: null,
  };
  r.log.push({
    t: Date.now(),
    state: "SIGNED",
    msg: `Route ${index} signed: W1 ${r.monero.W1}, ${assignment.length} W2, restore height ${restoreHeight}${escrows.length ? `, ${escrows.reduce((s, e) => s + e.orders.length, 0)} orders signed` : ""}`,
  });
  await routesDb.add(r);
  return r;
}
