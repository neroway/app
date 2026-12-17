"use client";
import { formatEther } from "viem";
import type { CostReview, OrderReview as Order } from "@/lib/app/sign";
import { CHAIN_NAME } from "@/lib/chains";
import { spanLabel } from "@/lib/app/eta";

const eth = (wei: string) => `${Number(formatEther(BigInt(wei))).toLocaleString("en-US", { maximumFractionDigits: 6 })} ETH`;
const when = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** A route before it is signed: what the destinations receive, the cost and the time, then every escrow order (
 * L4): what it does, to whom, how much, from when. A route without escrow orders shows the first part only. */
export function OrderReview({ orders, cost, onSign, onBack }: { orders: Order[]; cost: CostReview; onSign: () => void; onBack: () => void }) {
  const escrows = [...new Map(orders.map((o) => [o.chainId, o.escrow])).entries()];
  return (
    <section className="mt-6 border-t border-line pt-6" aria-label={orders.length ? "Orders to sign" : "Route to start"}>
      <span className="kicker text-[11px]">{orders.length ? "Orders to sign" : "Before you start"}</span>
      <h3 className="mt-2 text-[18px] text-ink">{orders.length ? "Check each order before you sign" : "Check your route before you start"}</h3>
      <p className="mt-1 text-[13.5px] text-muted">
        {orders.length
          ? "Your route key signs these orders once. The escrow pays each one to the address shown, from the time shown."
          : "Amounts are live exchange quotes for this route. After your deposit, this tab moves it on by itself."}
      </p>
      <dl className="mono mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]" data-cost>
        <dt className="text-faint">You send</dt>
        <dd className="text-ink">{eth(cost.inWei)}</dd>
        <dt className="text-faint">Destinations receive</dt>
        <dd className="text-ink">{eth(cost.outWei)}</dd>
        <dt className="text-faint">Route cost</dt>
        <dd className="text-ink">
          {eth(cost.costWei)} · {(cost.bps / 100).toFixed(2)}%
        </dd>
        <dt className="text-faint">Paid in</dt>
        <dd className="text-ink">{spanLabel(cost.minutes)} after your deposit</dd>
      </dl>
      <p className="mt-3 text-[13px] text-muted">Keep this tab open until the route is paid. It stays unlocked while your route moves.</p>
      {orders.length > 0 && <ol className="mt-4 grid gap-3">
        {orders.map((o, i) => (
          <li key={i} className="glass grid gap-1 p-4 text-[13.5px]" data-order={i}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-ink">{o.meaning}</span>
              <span className="mono text-ink">{o.amount === "all" ? "Whole remainder" : eth(o.amount)}</span>
            </div>
            <div className="mono break-all text-[12.5px] text-muted">To {o.recipient}</div>
            <div className="mono flex flex-wrap gap-x-4 text-[12px] text-faint">
              <span>{CHAIN_NAME[o.chainId] ?? `Chain ${o.chainId}`}</span>
              <span>From {when(o.notBefore)}</span>
              <span>Order fee {eth(o.relayerFee)}</span>
            </div>
          </li>
        ))}
      </ol>}
      <div className="mono mt-3 grid gap-1 text-[12px] text-faint">
        {escrows.map(([chainId, escrow]) => (
          <span key={chainId} className="break-all">
            Escrow on {CHAIN_NAME[chainId] ?? `chain ${chainId}`} · {escrow}
          </span>
        ))}
      </div>
      <div className="mt-5 flex items-center justify-end gap-3">
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn btn-ember" onClick={onSign}>
          {orders.length ? `Sign ${orders.length} ${orders.length === 1 ? "order" : "orders"}` : "Start route"}
        </button>
      </div>
    </section>
  );
}
