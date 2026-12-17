"use client";
/** One route as the route app runs it: steps, the deposit, wallets, payouts, signed orders, rescue and the step log. */
import { useEffect, useMemo, useState } from "react";
import { formatEther, formatUnits, isAddress } from "viem";
import { useAccount } from "wagmi";
import { estimateGas, getAccount, getBalance, getGasPrice, sendTransaction, switchChain, waitForTransactionReceipt } from "wagmi/actions";
import { wagmiConfig } from "@/lib/wagmi";
import { getKeystore } from "@/engine/client";
import { ROUTE_STEPS, stepIndex } from "@/lib/route";
import { chainLabel, type RuntimeConfig } from "@/lib/runtime";
import { executeCalldata, tokenBalance, usedIndices, routeIdOf, receiverOf } from "@/lib/app/escrow";
import { KIND, rescueIndex } from "@/lib/app/planner";
import { submitOne } from "@/lib/app/relayer";
import { walletSendFees } from "@/lib/app/routing";
import { seenByExchange } from "@/lib/app/inflight";
import { minutesLeft, spanLabel } from "@/lib/app/eta";
import { routesDb } from "@/lib/app/store";
import { log } from "@/lib/app/runner";
import type { AppRoute, Hex, SignedOrder } from "@/lib/app/types";
import { short, utcClock } from "@/lib/format";
import { useRouteApp } from "./RouteApp";
import { useNow } from "@/lib/useNow";

const xmr = (pico: string | null) => (pico ? (Number(pico) / 1e12).toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : "…");
const eth = (wei: string | bigint | null) => (wei === null ? "…" : formatEther(BigInt(wei)).replace(/(\.\d{6})\d+$/, "$1"));
const when = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** ETH rounded up to 6 decimals, so a shortfall is never shown smaller than it is. */
const ethUp = (wei: bigint) => formatEther(((wei + 10n ** 12n - 1n) / 10n ** 12n) * 10n ** 12n);

/** The fees of a send from `from`, read from the chain, and what its balance lacks for the value plus the gas. */
async function sendFees(chainId: number, from: Hex, to: Hex, value: bigint, data?: Hex) {
  const id = chainId as never;
  const [gasPrice, balance] = await Promise.all([getGasPrice(wagmiConfig, { chainId: id }), getBalance(wagmiConfig, { chainId: id, address: from })]);
  // Under the value the estimate itself fails (insufficient funds); the same call without value stands in for its gas.
  const gas = await estimateGas(wagmiConfig, { chainId: id, account: from, to, value: balance.value >= value ? value : 0n, data });
  return walletSendFees(gasPrice, gas, value, balance.value);
}

/** Sends from the connected wallet. `onSent` runs as soon as the hash exists, before the receipt, so a reload keeps it. */
async function sendFromWallet(chainId: number, to: Hex, value: bigint, data?: Hex, onSent?: (hash: Hex) => Promise<void>): Promise<Hex> {
  if (getAccount(wagmiConfig).chainId !== chainId) await switchChain(wagmiConfig, { chainId: chainId as never });
  const from = getAccount(wagmiConfig).address;
  if (!from) throw new Error("Connect a wallet first.");
  const fees = await sendFees(chainId, from, to, value, data);
  if (fees.shortWei > 0n) throw new Error(`This wallet needs ${ethUp(fees.shortWei)} ETH more to cover the amount and its gas. Nothing was sent.`);
  const { gas, maxFeePerGas, maxPriorityFeePerGas } = fees;
  const hash = await sendTransaction(wagmiConfig, { chainId: chainId as never, to, value, data, gas, maxFeePerGas, maxPriorityFeePerGas });
  await onSent?.(hash);
  await waitForTransactionReceipt(wagmiConfig, { chainId: chainId as never, hash });
  return hash;
}

export function RouteCard({ route: r }: { route: AppRoute }) {
  const { cfg, runner, tick } = useRouteApp();
  const { address } = useAccount();
  const cur = stepIndex(r.state);
  const nowMs = useNow();
  const wallets = useMemo(() => runner?.wallets(r.id) ?? [], [runner, r.id, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const name = (id: number) => (cfg ? chainLabel(cfg, id) : String(id));

  // Before the click: what the source wallet lacks for the deposit plus its gas, read again every 20 s while it is due.
  // A deposit the exchange already sees (sent from another wallet) is not asked for again.
  const depositDue = !!r.legA && r.state === "LEG_A_OPEN" && !r.legA.depositTx && !seenByExchange(r.legA.status) && !r.halted;
  const ownWallet = !!address && address.toLowerCase() === r.source.address.toLowerCase();
  const [shortWei, setShortWei] = useState<bigint>(0n);
  const depositAddress = r.legA?.depositAddress;
  const depositAmount = r.legA?.depositAmount;
  useEffect(() => {
    if (!depositDue || !ownWallet || !depositAddress || !depositAmount) return;
    let alive = true;
    const read = () =>
      sendFees(r.source.chainId, address as Hex, depositAddress as Hex, BigInt(depositAmount)).then(
        (f) => alive && setShortWei(f.shortWei),
        () => alive && setShortWei(0n),
      );
    void read();
    const t = setInterval(read, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [depositDue, ownWallet, address, r.source.chainId, depositAddress, depositAmount]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message.split("\n")[0]);
    } finally {
      setBusy(null);
    }
  };

  // The amount sent is the one the route signed (H1); both exchange hosts were checked to ask for exactly that.
  const deposit = () =>
    act("deposit", async () => {
      const cur = (await routesDb.get(r.id))!;
      if (cur.halted) throw new Error(cur.halted);
      if (cur.state !== "LEG_A_OPEN" || !cur.legA || cur.legA.depositTx || seenByExchange(cur.legA.status)) throw new Error("This route's deposit is already recorded.");
      const amount = BigInt(cur.source.amountWei);
      if (BigInt(cur.legA.depositAmount) !== amount) throw new Error("The exchange asks for a different amount than this route signed. Nothing was sent.");
      await sendFromWallet(cur.source.chainId, cur.legA.depositAddress as Hex, amount, undefined, async (hash) => {
        await routesDb.update(r.id, (x) => {
          x.legA!.depositTx = hash;
          log(x, `Deposit sent from your wallet: ${hash}`);
        });
      });
    });

  // Hop: one deposit per piece, each to the hop order both hosts confirmed for exactly that piece's amount.
  const depositPiece = (j: number) =>
    act("deposit", async () => {
      const cur = (await routesDb.get(r.id))!;
      if (cur.halted) throw new Error(cur.halted);
      const p = cur.hop?.[j];
      if (cur.state !== "LEG_A_OPEN" || !p?.order || p.depositTx || p.depositSeen) throw new Error("This route's deposit is already recorded.");
      if (BigInt(p.order.depositAmount) !== BigInt(p.amountIn)) throw new Error("The exchange asks for a different amount than this route signed. Nothing was sent.");
      await sendFromWallet(cur.source.chainId, p.order.depositAddress as Hex, BigInt(p.amountIn), undefined, async (hash) => {
        await routesDb.update(r.id, (x) => {
          x.hop![j].depositTx = hash;
          log(x, `Deposit ${j + 1} of ${x.hop!.length} sent from your wallet: ${hash}`);
        });
      });
    });
  const nextPiece = r.state === "LEG_A_OPEN" && !r.halted ? (r.hop?.find((p) => p.order && !p.depositTx && !p.depositSeen) ?? null) : null;

  // M7: the user's own word that the refund arrived closes a leg A the exchange reports as refunded.
  const confirmRefund = () =>
    act("refund", async () => {
      await routesDb.update(r.id, (x) => {
        if (!x.refundReported || (x.state !== "LEG_A_OPEN" && x.state !== "LEG_A_HELD")) throw new Error("This route has already moved on.");
        x.state = "LEG_A_REFUNDED";
        log(x, "You confirmed the refund arrived at your source address");
      });
    });

  const left = minutesLeft(r, nowMs);
  return (
    <li id={r.id} className="glass scroll-mt-28 p-6" data-route={r.id} data-state={r.state}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="mono text-[13px]">
          Route {r.index} · {r.draft.amount} {r.draft.sourceAsset} · {name(r.source.chainId)}
        </span>
        <span className="mono text-[12px] text-muted" aria-label="Route state">
          {r.state.replaceAll("_", " ").toLowerCase()}
          {left ? ` · paid in ${spanLabel(left)}` : ""}
          {r.nextAt && r.nextAt * 1000 > nowMs ? ` · next step ${utcClock(new Date(r.nextAt * 1000))}` : ""}
        </span>
      </div>
      <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {ROUTE_STEPS.map((s, i) => (
          <li key={s.label} aria-current={i === cur ? "step" : undefined} className={`rounded-[8px] border px-3 py-2.5 text-[13px] ${i < cur || r.state === "DONE" ? "border-mint/40 text-ink" : i === cur ? "border-ember text-ink" : "border-line text-faint"}`}>
            {s.label}
          </li>
        ))}
      </ol>

      {depositDue && r.legA && (
        <div className="mt-5 flex flex-col gap-3 rounded-[10px] border border-ember/50 p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Deposit">
          <div className="text-[14px]">
            Send <span className="mono">{eth(r.legA.depositAmount)} ETH</span> on {name(r.source.chainId)} to the exchange
            <span className="mono mt-1 block break-all text-[12.5px] text-muted">{r.legA.depositAddress}</span>
            {ownWallet && shortWei > 0n && (
              <span className="mt-1 block text-[12.5px] text-amber" role="status">
                Add {ethUp(shortWei)} ETH to this wallet on {name(r.source.chainId)} to cover the amount and its gas.
              </span>
            )}
          </div>
          <button className="btn btn-ember" disabled={!!busy || !ownWallet || shortWei > 0n} onClick={deposit}>
            {busy === "deposit" ? "Confirm in your wallet" : "Send from wallet"}
          </button>
        </div>
      )}

      {nextPiece && (
        <div className="mt-5 flex flex-col gap-3 rounded-[10px] border border-ember/50 p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Deposit">
          <div className="text-[14px]">
            {r.hop!.length > 1 ? `Deposit ${nextPiece.j + 1} of ${r.hop!.length}: send ` : "Send "}
            <span className="mono">{eth(nextPiece.amountIn)} ETH</span> on {name(r.source.chainId)} to the exchange
            <span className="mono mt-1 block break-all text-[12.5px] text-muted">{nextPiece.order!.depositAddress}</span>
          </div>
          <button className="btn btn-ember" disabled={!!busy || !address || address.toLowerCase() !== r.source.address.toLowerCase()} onClick={() => depositPiece(nextPiece.j)}>
            {busy === "deposit" ? "Confirm in your wallet" : "Send from wallet"}
          </button>
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Monero wallets">
        {(["W1", ...r.w2.map((w) => w.label)] as const).map((label) => {
          const live = wallets.find((w) => w.label === label);
          const plan = r.w2.find((w) => w.label === label);
          const conf = label === "W1" ? r.w1.confirmations : (plan?.confirmations ?? 0);
          const text =
            live?.phase === "syncing" || live?.phase === "opening"
              ? `Syncing ${live.pct !== null ? Math.round(live.pct * 100) + "%" : ""}`
              : live?.phase === "error"
                ? "Reconnecting"
                : `${conf} / ${r.required}`;
          return (
            <div key={label} className="rounded-[8px] border border-line px-3 py-2.5" data-wallet={label}>
              <span className="mono text-[12px] text-muted">{label}</span>
              <span className="mono mt-1 block text-[13px]">{text}</span>
              {plan?.amount && <span className="mono block text-[11.5px] text-faint">{xmr(plan.amount)} XMR</span>}
            </div>
          );
        })}
      </div>

      {r.w2.some((w) => w.legB) && (
        <ul className="rows mt-5 text-[13.5px]" aria-label="Payouts">
          {r.w2
            .filter((w) => w.legB)
            .map((w) => {
              const d = r.draft.destinations.find((x) => x.id === w.destinationId)!;
              return (
                <li key={w.label} className="grid gap-1 py-2.5 sm:grid-cols-[80px_1fr_auto]">
                  <span className="mono text-muted">{w.label}</span>
                  <span className="mono break-all">
                    {short(d.address, 8, 6)} · {name(d.chainId)}
                    {w.legB!.payoutHash && <span className="block text-[12px] text-faint">payout {short(w.legB!.payoutHash, 10, 8)}</span>}
                  </span>
                  <span className="mono text-muted">{w.legB!.amountOut ? `${eth(w.legB!.amountOut)} ETH` : w.legB!.status}</span>
                </li>
              );
            })}
        </ul>
      )}

      {r.escrows.map((e) => (
        <Orders key={e.chainId} route={r} chainId={e.chainId} name={name(e.chainId)} act={act} busy={busy} />
      ))}

      {cfg && <Rescue route={r} cfg={cfg} act={act} busy={busy} />}

      {r.refundReported && (r.state === "LEG_A_OPEN" || r.state === "LEG_A_HELD") && (
        <div className="mt-5 flex flex-col gap-3 rounded-[10px] border border-line p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Refund">
          <span className="text-[14px]">The exchange reports your deposit returned to {short(r.source.address, 8, 6)}. Once you see it there, close this route.</span>
          <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={confirmRefund}>
            {busy === "refund" ? "Closing" : "I received it"}
          </button>
        </div>
      )}

      {(err || r.halted || r.error) && (
        <p className="mt-4 text-[13.5px] text-amber" role="status">
          {err ?? r.halted ?? r.error}
        </p>
      )}

      <details className="mt-5">
        <summary className="cursor-pointer text-[13.5px] text-muted">Step log · {r.log.length}</summary>
        <ol className="mono mt-3 grid gap-1.5 text-[12px]" aria-label="Step log">
          {r.log.map((l, i) => (
            <li key={i} className="grid grid-cols-[150px_1fr] gap-3">
              <span className="text-faint">{new Date(l.t).toISOString().slice(5, 19).replace("T", " ")}</span>
              <span className="break-all">{l.msg}</span>
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}

function Orders({
  route: r,
  chainId,
  name,
  act,
  busy,
}: {
  route: AppRoute;
  chainId: number;
  name: string;
  act: (k: string, fn: () => Promise<void>) => Promise<void>;
  busy: string | null;
}) {
  const e = r.escrows.find((x) => x.chainId === chainId)!;
  const now = useNow() / 1000;
  const submit = (o: SignedOrder) =>
    act(`o${o.order.index}`, async () => {
      const hash = await sendFromWallet(chainId, e.escrow, 0n, executeCalldata(o.order, o.signature));
      await routesDb.update(r.id, (x) => log(x, `${o.meaning} submitted from your wallet: ${hash}`));
    });
  return (
    <div className="mt-5 rounded-[10px] border border-line p-4" aria-label={`Signed orders on ${name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="kicker text-[11px]">Signed orders · {name}</span>
        <span className="mono text-[11.5px] text-faint">Receiver {short(e.receiver, 8, 6)}</span>
      </div>
      <ul className="rows mt-3 text-[13.5px]">
        {e.orders.map((o) => {
          const done = e.executed[o.order.index];
          const due = Number(o.order.notBefore) <= now && Number(o.order.expiry) >= now;
          return (
            <li key={o.order.index} className="grid items-center gap-2 py-2.5 sm:grid-cols-[1fr_auto_auto]" data-order={o.order.index}>
              <span>
                {o.meaning}
                <span className="mono block text-[12px] text-faint">
                  {o.order.kind === KIND.SWEEP ? "remainder" : `${eth(o.order.amount)} ETH`} · from {when(Number(o.order.notBefore))}
                </span>
              </span>
              <span className="mono text-[12px] text-muted">{done ? (typeof done === "string" ? `ran ${short(done, 8, 6)}` : "ran") : due ? "due" : "waiting"}</span>
              {!done && due ? (
                <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => submit(o)}>
                  {busy === `o${o.order.index}` ? "Confirm in wallet" : "Submit it yourself"}
                </button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** RESCUE: a stock token sent to this route's Receiver by mistake goes to an address the user signs for. */
function Rescue({ route: r, cfg, act, busy }: { route: AppRoute; cfg: RuntimeConfig; act: (k: string, fn: () => Promise<void>) => Promise<void>; busy: string | null }) {
  const chains = cfg.chains.filter((c) => c.escrow && c.feedRegistry && c.tokens.some((t) => t.kind === "stock"));
  const { address } = useAccount();
  const [open, setOpen] = useState(false);
  const [chainId, setChainId] = useState(chains[0]?.id ?? 0);
  const chain = chains.find((c) => c.id === chainId);
  const stocks = chain?.tokens.filter((t) => t.kind === "stock") ?? [];
  const [token, setToken] = useState<string>("");
  const [to, setTo] = useState("");
  const [held, setHeld] = useState<{ receiver: Hex; amount: bigint } | null>(null);
  const tokenAddr = (stocks.find((t) => t.symbol === token) ?? stocks[0])?.address ?? null;

  useEffect(() => {
    if (!open || !chain || !tokenAddr) return;
    let alive = true;
    void (async () => {
      const routeId = routeIdOf(r.signer, r.salt);
      const receiver = await receiverOf(chain.id, chain.escrow!, routeId);
      const amount = await tokenBalance(chain.id, tokenAddr, receiver);
      if (alive) setHeld({ receiver, amount });
    })().catch(() => alive && setHeld(null));
    return () => {
      alive = false;
    };
  }, [open, chain, tokenAddr, r.signer, r.salt, busy]);

  if (!chains.length) return null;
  const sym = token || stocks[0]?.symbol;
  const recover = () =>
    act("rescue", async () => {
      const recipient = (to || address) as Hex;
      if (!isAddress(recipient)) throw new Error("Enter the address that receives the token.");
      const routeId = routeIdOf(r.signer, r.salt);
      const used = await usedIndices(chain!.id, chain!.escrow!, routeId);
      const nowS = Math.floor(Date.now() / 1000);
      const order = {
        salt: r.salt,
        index: rescueIndex(used, (r.escrows.find((x) => x.chainId === chain!.id)?.orders ?? []).map((o) => o.order.index)),
        kind: KIND.RESCUE,
        token: tokenAddr!,
        recipient,
        amount: (2n ** 256n - 1n).toString(),
        tokenOut: "0x0000000000000000000000000000000000000000" as Hex,
        maxSlippageBps: 0,
        minOut: "0",
        notBefore: String(nowS - 60),
        expiry: String(nowS + 7 * 86_400),
        relayerFee: "0",
      } as const;
      const ks = await getKeystore();
      const { signatures } = await ks.signOrders({ index: r.index, domain: { name: "Neroway", version: "1", chainId: chain!.id, verifyingContract: chain!.escrow! }, orders: [order] });
      let note: string;
      if (cfg.relayer) {
        await submitOne(cfg, chain!.id, r.signer, r.salt, order, signatures[0]);
        note = `Rescue of ${sym} signed (index ${order.index}) and handed to the relayer`;
      } else {
        const hash = await sendFromWallet(chain!.id, chain!.escrow!, 0n, executeCalldata(order, signatures[0]));
        note = `Rescue of ${sym} submitted from your wallet: ${hash}`;
      }
      await routesDb.update(r.id, (x) => {
        log(x, note);
        const plan = x.escrows.find((p) => p.chainId === chain!.id);
        if (plan) plan.orders.push({ order, signature: signatures[0], meaning: `Rescue ${sym}`, destinationId: null });
      });
    });

  return (
    <details className="mt-5" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-[13.5px] text-muted">Recover a stock token sent to this route by mistake</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_1fr_1.6fr_auto] md:items-center" aria-label="Rescue">
        <select className="field h-[40px]" aria-label="Rescue chain" value={chainId} onChange={(e) => setChainId(Number(e.target.value))}>
          {chains.map((c) => (
            <option key={c.id} value={c.id}>
              {chainLabel(cfg, c.id)}
            </option>
          ))}
        </select>
        <select className="field mono h-[40px]" aria-label="Rescue token" value={sym} onChange={(e) => setToken(e.target.value)}>
          {stocks.map((t) => (
            <option key={t.symbol}>{t.symbol}</option>
          ))}
        </select>
        <input className="field mono h-[40px]" placeholder={address ?? "0x… receives the token"} aria-label="Rescue recipient" value={to} onChange={(e) => setTo(e.target.value.trim())} />
        <button className="btn btn-light btn-sm" disabled={!!busy || !held || held.amount === 0n} onClick={recover}>
          {busy === "rescue" ? "Signing" : "Recover"}
        </button>
      </div>
      <p className="mono mt-2 text-[12px] text-faint" aria-label="Rescue balance">
        {held ? `Receiver ${short(held.receiver, 8, 6)} holds ${formatUnits(held.amount, (stocks.find((t) => t.symbol === sym)?.decimals ?? 18))} ${sym}` : "Reading the Receiver"}
      </p>
    </details>
  );
}
