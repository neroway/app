"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatEther, parseEther } from "viem";
import { useAccount } from "wagmi";
import { useRouteApp } from "@/components/app/RouteApp";
import { chainLabel } from "@/lib/runtime";
import { signRoute, SignStopped, type CostReview, type OrderReview as Order } from "@/lib/app/sign";
import { warmW1Check } from "@/lib/app/w1check.browser";
import { maxSplit, MIN_ROUTE_WEI, PAYOUT_RANGE, payoutCount, splitOpensAt } from "@/lib/app/planner";
import { routeMinutes, spanLabel } from "@/lib/app/eta";
import { askToNotify } from "@/lib/app/attention";
import { ASSETS, routePlanner, type Destination, type DestinationCheck, type RouteDraft } from "@/lib/data";
import { checkDestination, hasHistory } from "@/lib/data/chain";
import { CHAIN_NAME, type ChainId } from "@/lib/chains";
import { computeScore, DELAY_LABEL, hasFingerprint, type DelayBand } from "@/lib/score";
import { ScorePanel } from "./ScorePanel";
import { AssetMark } from "@/components/AssetMark";
import { logoOf } from "@/lib/data/logos";
import { OrderReview } from "./OrderReview";
import { Seg, Switch } from "./Controls";

const CHAIN_IDS: ChainId[] = [4663, 42161, 8453];
/** The draft survives a move to another page in this tab (mainnet trial: the form emptied on a client-side navigation). */
const DRAFT_KEY = "neroway:draft";
let seq = 0;
const newDest = (kind: Destination["kind"] = "send"): Destination => ({
  id: `d${++seq}`,
  kind,
  chainId: 4663,
  asset: kind === "stock" ? "NVDA" : "ETH",
  address: "",
  share: 50,
  schedule: { kind: kind === "stock" ? "recurring" : "now", startsAt: null, every: kind === "stock" ? "week" : null, count: kind === "stock" ? 4 : null },
});

export function RouteBuilder({ embedded = false }: { embedded?: boolean }) {
  const { address } = useAccount();
  const app = useRouteApp();
  const router = useRouter();
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [signStep, setSignStep] = useState<string | null>(null);
  const [review, setReview] = useState<{ orders: Order[]; cost: CostReview; answer: (ok: boolean) => void } | null>(null);
  const live = app.on && !!app.cfg;
  const chainIds: ChainId[] = live ? app.cfg!.chains.map((c) => c.id) : CHAIN_IDS;
  const nameOf = (c: ChainId) => (live ? chainLabel(app.cfg!, c) : CHAIN_NAME[c]);
  const firstChain = chainIds[0] ?? 4663;
  const assetsOf = (chainId: ChainId, kind: "source" | "send" | "stock") => {
    if (live) {
      const toks = app.cfg!.chains.find((c) => c.id === chainId)?.tokens ?? [];
      return toks.filter((t) => (kind === "stock" ? t.kind === "stock" : kind === "source" ? t.kind === "native" : t.kind !== "stock")).map((t) => t.symbol);
    }
    return ASSETS.filter((a) => a.chainId === chainId && (kind === "source" ? a.source : a.directPayout && (kind === "stock" ? a.kind === "stock" : a.kind !== "stock"))).map((a) => a.symbol);
  };
  const stockChain = live ? (app.cfg!.chains.find((c) => c.tokens.some((t) => t.kind === "stock"))?.id ?? firstChain) : 4663;
  const [draft, setDraft] = useState<RouteDraft>(() => ({
    sourceChain: 4663 as ChainId,
    sourceAsset: "ETH",
    amount: "",
    destinations: [newDest("send"), newDest("stock")],
    split: 2,
    delay: "1to6h",
    spread: false,
    fallback: "",
  }));
  const restored = useRef(false);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (saved) {
        const d = JSON.parse(saved) as RouteDraft;
        if (Array.isArray(d.destinations) && d.destinations.length) {
          seq = Math.max(seq, ...d.destinations.map((x) => Number(String(x.id).slice(1)) || 0));
          // Read after hydration on purpose: the static page renders the empty form first.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setDraft(d);
        }
      }
    } catch {
      // a broken saved draft is dropped; the form starts empty
    }
    restored.current = true;
  }, []);
  useEffect(() => {
    if (restored.current) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft]);
  const [checks, setChecks] = useState<Record<string, DestinationCheck | null>>({});
  // When the host's chains arrive, move a draft that names an unserved chain onto a served one (once).
  const [chainsSynced, setChainsSynced] = useState(false);
  if (live && !chainsSynced) {
    setChainsSynced(true);
    if (!chainIds.includes(draft.sourceChain))
      setDraft((p) => ({
        ...p,
        sourceChain: firstChain,
        destinations: p.destinations.map((d) => ({ ...d, chainId: d.kind === "stock" ? stockChain : firstChain })),
      }));
  }

  // the W1 of the index the next route takes is read over the last two days while the builder is open.
  const unlocked = !!app.keystore?.unlocked;
  useEffect(() => {
    if (live && unlocked) void warmW1Check(app.cfg!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, unlocked]);

  // Destination history: nonce, balance and code through the chain's public RPC.
  useEffect(() => {
    const timers = draft.destinations.map((d) =>
      setTimeout(async () => {
        if (!/^0x[0-9a-fA-F]{40}$/.test(d.address)) return;
        const r = await checkDestination(d.chainId, d.address);
        setChecks((c) => ({ ...c, [`${d.chainId}:${d.address.toLowerCase()}`]: r }));
      }, 450),
    );
    return () => timers.forEach(clearTimeout);
  }, [draft.destinations]);

  // Routes start at 0.1 ETH, and a smaller amount takes fewer W2 wallets (planner maxSplit); signing applies the same.
  const amountWei = (() => {
    try {
      return draft.amount ? parseEther(draft.amount) : null;
    } catch {
      return null;
    }
  })();
  const belowMin = amountWei !== null && amountWei < MIN_ROUTE_WEI;
  const splitCap = amountWei !== null ? maxSplit(amountWei) : 4;
  const split = Math.min(draft.split, splitCap) as RouteDraft["split"];

  const checkOf = (d: Destination) => checks[`${d.chainId}:${d.address.toLowerCase()}`];
  const sameAsSource = (d: Destination) => !!address && d.address.toLowerCase() === address.toLowerCase();

  const result = useMemo(
    () =>
      computeScore({
        exactAmount: hasFingerprint(draft.amount),
        split,
        delay: draft.delay,
        spread: draft.spread,
        destinationHistory: draft.destinations.some((d) => {
          const c = checkOf(d);
          return !!c && hasHistory(c);
        }),
        sameAsSource: draft.destinations.some(sameAsSource),
        scheduled: draft.destinations.some((d) => d.schedule.kind !== "now"),
        // The fallback matters only when a final sweep exists; an empty field defaults to an escrow destination.
        fallbackSameAsSource: draft.destinations.some((d) => d.schedule.kind !== "now" || d.kind === "stock")
          ? !!address && !!draft.fallback && draft.fallback.toLowerCase() === address.toLowerCase()
          : undefined,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, checks, address, split],
  );

  const set = <K extends keyof RouteDraft>(k: K, v: RouteDraft[K]) => setDraft((p) => ({ ...p, [k]: v }));
  const setDest = (id: string, patch: Partial<Destination>) =>
    setDraft((p) => ({ ...p, destinations: p.destinations.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));

  const sourceAssets = assetsOf(draft.sourceChain, "source");
  const ready = live && !!app.keystore?.unlocked && !!address && !belowMin;
  const signLabel = !live ? "Sign route" : !app.keystore?.unlocked ? "Unlock your seed to sign" : !address ? "Connect a wallet to sign" : signing ? (signStep ?? "Signing") : "Sign route";
  const submit = async () => {
    if (!ready || signing) return;
    setSigning(true);
    setSignError(null);
    askToNotify();
    try {
      const r = await signRoute(app.cfg!, draft, address!, {
        review: (orders, cost) => new Promise<boolean>((answer) => setReview({ orders, cost, answer })),
        onStep: setSignStep,
      });
      sessionStorage.removeItem(DRAFT_KEY);
      router.push(`/routes/#${r.id}`);
    } catch (e) {
      if (!(e instanceof SignStopped)) setSignError((e as Error).message);
    } finally {
      setReview(null);
      setSignStep(null);
      setSigning(false);
    }
  };
  const shares = draft.destinations.reduce((s, d) => s + d.share, 0);
  const paidIn = spanLabel(routeMinutes(draft.delay, draft.spread, split, app.cfg?.monero.confirmations ?? 10));
  const eth = (wei: bigint) => formatEther(wei).replace(/\.0$/, "");

  return (
    <div className={`grid gap-6 ${embedded ? "lg:grid-cols-[1.35fr_1fr]" : "xl:grid-cols-[1.4fr_1fr]"}`}>
      <form
        className="glass p-5 md:p-7"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        aria-label="Route builder"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="kicker text-[11px]">Route builder</span>
            {embedded && <h3 className="mt-2 text-[30px] font-medium tracking-[-0.03em]">Build a route</h3>}
          </div>
          <span className="mono text-[12px] text-faint">
            {draft.destinations.length} destination{draft.destinations.length === 1 ? "" : "s"} · split {split}
          </span>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-[1.3fr_0.8fr_1fr]">
          <div>
            <span className="label">Source chain</span>
            <select className="field" value={draft.sourceChain} onChange={(e) => {
              const c = Number(e.target.value) as ChainId;
              setDraft((p) => ({ ...p, sourceChain: c, sourceAsset: "ETH" }));
            }} aria-label="Source chain">
              {chainIds.map((c) => (
                <option key={c} value={c}>
                  {nameOf(c)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="label">Asset</span>
            <div className="relative">
              <AssetMark symbol={draft.sourceAsset} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
              <select className={`field mono ${logoOf(draft.sourceAsset) ? "pl-11" : ""}`} value={draft.sourceAsset} onChange={(e) => set("sourceAsset", e.target.value)} aria-label="Source asset">
                {sourceAssets.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <span className="label">Amount</span>
            <input
              className="field mono"
              inputMode="decimal"
              placeholder="0.5"
              value={draft.amount}
              onChange={(e) => set("amount", e.target.value.replace(/[^0-9.]/g, ""))}
              aria-label="Amount"
            />
            <span className={`mt-2 block text-[12.5px] ${belowMin ? "text-amber" : "text-faint"}`}>Routes start at {eth(MIN_ROUTE_WEI)} ETH</span>
          </div>
        </div>

        <div className="mt-7">
          <div className="flex items-center justify-between">
            <span className="label mb-0">Destinations</span>
            <span className={`mono text-[12px] ${shares === 100 ? "text-faint" : "text-amber"}`}>{shares}% assigned</span>
          </div>
          <ul className="mt-3 grid gap-3">
            {draft.destinations.map((d, i) => {
              const c = checkOf(d);
              const payoutAssets = assetsOf(d.chainId, d.kind === "stock" ? "stock" : "send");
              return (
                <li key={d.id} className="@container rounded-[10px] border border-line bg-black/25 p-3.5">
                  {/* Three layouts by the row's own width: stacked; type and chain, then asset and share; one row. */}
                  <div className="grid gap-3 @min-[24rem]:grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)] @min-[24rem]:items-center @min-[36rem]:grid-cols-[24px_minmax(0,0.85fr)_minmax(0,1.3fr)_minmax(0,0.7fr)_120px]">
                    <span className="mono text-[12px] text-faint">{String(i + 1).padStart(2, "0")}</span>
                    <select
                      className="field h-[40px]"
                      value={d.kind}
                      aria-label={`Destination ${i + 1} type`}
                      onChange={(e) => {
                        const kind = e.target.value as Destination["kind"];
                        setDest(d.id, { kind, chainId: kind === "stock" ? stockChain : d.chainId, asset: kind === "stock" ? (assetsOf(stockChain, "stock")[0] ?? "NVDA") : "ETH" });
                      }}
                    >
                      <option value="send">Send</option>
                      <option value="stock">Buy stock</option>
                    </select>
                    <select
                      className="field h-[40px]"
                      value={d.chainId}
                      disabled={d.kind === "stock"}
                      aria-label={`Destination ${i + 1} chain`}
                      onChange={(e) => setDest(d.id, { chainId: Number(e.target.value) as ChainId, asset: "ETH" })}
                    >
                      {chainIds.map((cid) => (
                        <option key={cid} value={cid}>
                          {nameOf(cid)}
                        </option>
                      ))}
                    </select>
                    <div className="relative @min-[24rem]:col-start-2 @min-[36rem]:col-start-auto">
                      <AssetMark symbol={d.asset} size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <select
                        className={`field mono h-[40px] ${logoOf(d.asset) ? "pl-10" : ""}`}
                        value={d.asset}
                        onChange={(e) => setDest(d.id, { asset: e.target.value })}
                        aria-label={`Destination ${i + 1} asset`}
                      >
                        {payoutAssets.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="relative w-[84px] @min-[36rem]:w-[76px]">
                        <input
                          className="field mono h-[40px] pr-7 text-right"
                          inputMode="numeric"
                          value={d.share}
                          onChange={(e) => setDest(d.id, { share: Math.max(0, Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0)) })}
                          aria-label={`Destination ${i + 1} share in percent`}
                        />
                        <span className="mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-faint">%</span>
                      </div>
                      <button
                        type="button"
                        className="grid h-[36px] w-[36px] place-items-center rounded-[6px] text-faint hover:bg-white/5 hover:text-ink"
                        aria-label={`Remove destination ${i + 1}`}
                        onClick={() => setDraft((p) => ({ ...p, destinations: p.destinations.filter((x) => x.id !== d.id) }))}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 @min-[24rem]:grid-cols-[24px_minmax(0,1fr)] @min-[24rem]:items-center @min-[30rem]:grid-cols-[24px_minmax(0,1.5fr)_minmax(12rem,1fr)]">
                    <span className="hidden @min-[24rem]:block" />
                    <div className="relative">
                      <input
                        className={`field mono h-[40px] text-[13.5px] ${d.address ? "pr-[118px]" : ""}`}
                        placeholder="0x… fresh address"
                        spellCheck={false}
                        value={d.address}
                        onChange={(e) => setDest(d.id, { address: e.target.value.trim() as Destination["address"] })}
                        aria-label={`Destination ${i + 1} address`}
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2">
                        {sameAsSource(d) ? (
                          <span className="chip text-rose">Same as source</span>
                        ) : c ? (
                          hasHistory(c) ? <span className="chip text-amber">Has history</span> : <span className="chip text-mint">Fresh</span>
                        ) : null}
                      </span>
                    </div>
                    <select
                      className="field h-[40px] @min-[24rem]:col-start-2 @min-[30rem]:col-start-auto"
                      aria-label={`Destination ${i + 1} timing`}
                      value={d.schedule.kind === "recurring" ? `rec-${d.schedule.every}` : d.schedule.kind}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDest(d.id, {
                          schedule:
                            v === "now"
                              ? { kind: "now", startsAt: null, every: null, count: null }
                              : v === "once"
                                ? { kind: "once", startsAt: Math.floor(Date.now() / 1000) + 86_400, every: null, count: 1 }
                                : { kind: "recurring", startsAt: null, every: v === "rec-day" ? "day" : "week", count: v === "rec-day" ? 30 : 4 },
                        });
                      }}
                    >
                      <option value="now">Pay now</option>
                      <option value="once">Pay on a date</option>
                      <option value="rec-day">Every day</option>
                      <option value="rec-week">Every week</option>
                    </select>
                  </div>
                  {(d.schedule.kind === "once" || d.schedule.kind === "recurring") && (
                    <div className="mt-3 grid gap-3 @min-[24rem]:grid-cols-[24px_minmax(0,1fr)] @min-[24rem]:items-center">
                      <span className="hidden @min-[24rem]:block" />
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                        <label className="flex flex-wrap items-center gap-3 text-[13.5px] text-muted">
                          {d.schedule.kind === "once" ? "Pay on" : "First payout on"}
                          <input
                            type="datetime-local"
                            className="field mono h-[40px] w-auto text-[13.5px]"
                            aria-label={`Destination ${i + 1} date`}
                            value={d.schedule.startsAt ? localInput(d.schedule.startsAt) : ""}
                            onChange={(e) => setDest(d.id, { schedule: { ...d.schedule, startsAt: e.target.value ? Math.floor(new Date(e.target.value).getTime() / 1000) : null } })}
                          />
                        </label>
                        {d.schedule.kind === "recurring" && d.schedule.every && (
                          <label className="flex flex-wrap items-center gap-3 text-[13.5px] text-muted">
                            Payouts
                            <select
                              className="field h-[40px] w-auto text-[13.5px]"
                              aria-label={`Destination ${i + 1} payouts`}
                              value={payoutCount(d.schedule.every, d.schedule.count)}
                              onChange={(e) => setDest(d.id, { schedule: { ...d.schedule, count: Number(e.target.value) } })}
                            >
                              {(() => {
                                const every = d.schedule.every;
                                const [lo, hi] = PAYOUT_RANGE[every];
                                return Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((n) => (
                                  <option key={n} value={n}>
                                    {n} payouts, one a {every}
                                  </option>
                                ));
                              })()}
                            </select>
                          </label>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft((p) => ({ ...p, destinations: [...p.destinations, { ...newDest("send"), chainId: firstChain }] }))}>
              + Add a send
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() =>
                setDraft((p) => ({ ...p, destinations: [...p.destinations, { ...newDest("stock"), chainId: stockChain, asset: assetsOf(stockChain, "stock")[0] ?? "NVDA" }] }))
              }>
              + Add a stock buy
            </button>
          </div>
        </div>

        <div className="mt-7 grid gap-5 md:grid-cols-[auto_1fr]">
          <div>
            <span className="label">Split into W2 wallets</span>
            <Seg label="Split" value={split} onChange={(v) => set("split", v)} options={[1, 2, 3, 4].map((n) => ({ value: n as 1 | 2 | 3 | 4, label: String(n), disabled: n > splitCap }))} />
            {splitCap < 4 && <span className="mt-2 block text-[12.5px] text-muted">Split into {splitCap + 1} from {eth(splitOpensAt(splitCap + 1))} ETH</span>}
          </div>
          <div>
            <span className="label">Timing</span>
            <Seg
              label="Timing"
              value={draft.delay}
              onChange={(v) => set("delay", v as DelayBand)}
              options={(Object.keys(DELAY_LABEL) as DelayBand[]).map((k) => ({ value: k, label: DELAY_LABEL[k] }))}
            />
            <span className="mt-2 block text-[12.5px] text-muted">Paid {paidIn} after your deposit</span>
          </div>
        </div>
        <div className="rows mt-5">
          <Switch checked={draft.spread} onChange={(v) => set("spread", v)} label={"Spread payouts over more than 6\u00a0h"} hint="Each W2 pays out on its own clock" />
          <div className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between">
            <span>
              <span className="block text-[14.5px]">Fallback address</span>
              <span className="block text-[12.5px] text-faint">Receives any remainder from the last sweep</span>
            </span>
            <input
              className="field mono h-[40px] md:w-[300px]"
              placeholder="First scheduled destination"
              value={draft.fallback}
              spellCheck={false}
              onChange={(e) => set("fallback", e.target.value.trim() as RouteDraft["fallback"])}
              aria-label="Fallback address"
            />
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[13.5px] text-muted">
            <span className="mono text-ink">Neroway fee up to 0.9%</span> inside the exchange rates · you see what arrives before you start
          </div>
          <div className="flex items-center gap-3">
            {!live && !routePlanner.wired && <span className="mono whitespace-nowrap text-[12px] text-faint">Coming soon</span>}
            <button type="submit" className="btn btn-ember" disabled={live ? !ready || signing : !routePlanner.wired}>
              {signLabel}
            </button>
          </div>
        </div>
        {review && (
          <OrderReview
            orders={review.orders}
            cost={review.cost}
            onSign={() => {
              review.answer(true);
              setReview(null);
            }}
            onBack={() => review.answer(false)}
          />
        )}
        {signError && (
          <p className="mt-4 text-[14px] text-rose" role="alert">
            {signError}
          </p>
        )}
      </form>

      <div className="flex flex-col gap-6">
        <ScorePanel result={result} compact={embedded} />
        <div className="glass p-5 md:p-6">
          <span className="kicker text-[11px]">This route</span>
          <ol className="rows mt-4 text-[14px]">
            <Row k="Source" v={`${draft.amount ? `${draft.amount} ` : ""}${draft.sourceAsset} · ${nameOf(draft.sourceChain)}`} />
            <Row k="Through" v={`W1, then ${split} W2 wallet${split === 1 ? "" : "s"}`} />
            <Row k="Paid in" v={paidIn} />
            <Row
              k="Payouts"
              v={draft.destinations.map((d) => `${d.kind === "stock" ? "Buy " : ""}${d.asset} ${d.share}%`).join(" · ") || "…"}
            />
          </ol>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <li className="flex items-baseline justify-between gap-4 py-2.5">
      <span className="text-muted">{k}</span>
      <span className="mono text-right text-[13px]">{v}</span>
    </li>
  );
}

function localInput(unix: number): string {
  const d = new Date(unix * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
