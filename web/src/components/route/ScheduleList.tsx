"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { routeStore, type RouteRecord } from "@/lib/data";
import { CHAIN_NAME } from "@/lib/chains";
import { useRouteApp } from "@/components/app/RouteApp";
import { usedIndices } from "@/lib/app/escrow";
import { KIND } from "@/lib/app/planner";
import { formatEther } from "viem";
import { useNow } from "@/lib/useNow";

/** Scheduled payouts and stock buys of the routes this browser holds. */
export function ScheduleList() {
  const app = useRouteApp();
  if (app.on) return <AppSchedules />;
  return <StaticSchedules />;
}

/** Each signed order with its date; whether it ran is the escrow's bitmap, read now. */
function AppSchedules() {
  const { routes } = useRouteApp();
  const now = useNow();
  const [used, setUsed] = useState<Record<string, Set<number>>>({});
  useEffect(() => {
    let alive = true;
    void (async () => {
      const out: Record<string, Set<number>> = {};
      for (const r of routes ?? []) for (const e of r.escrows) out[`${r.id}:${e.chainId}`] = await usedIndices(e.chainId, e.escrow, e.routeId).catch(() => new Set<number>());
      if (alive) setUsed(out);
    })();
    return () => {
      alive = false;
    };
  }, [routes]);
  const rows = (routes ?? []).flatMap((r) => r.escrows.flatMap((e) => e.orders.map((o) => ({ r, e, o }))));
  return (
    <div className="glass p-6 md:p-8">
      <span className="kicker text-[11px]">Your schedules</span>
      {routes === null ? (
        <div className="mt-5 h-[160px] animate-pulse rounded-[8px] bg-white/5" aria-busy="true" />
      ) : rows.length === 0 ? (
        <Empty />
      ) : (
        <ul className="rows mt-4" aria-label="Signed orders">
          {rows.map(({ r, e, o }) => {
            const ran = used[`${r.id}:${e.chainId}`]?.has(o.order.index);
            return (
              <li key={`${r.id}:${e.chainId}:${o.order.index}`} className="grid grid-cols-[1fr_auto] gap-2 py-3 text-[14px]" data-schedule={`${r.id}:${o.order.index}`} data-ran={ran ? "1" : "0"}>
                <span>
                  {o.meaning}
                  <span className="mono block text-[12px] text-faint">
                    Route {r.index} · {o.order.kind === KIND.SWEEP ? "remainder" : `${formatEther(BigInt(o.order.amount))} ETH`} · {new Date(Number(o.order.notBefore) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC
                  </span>
                </span>
                <span className="mono text-muted">{ran ? "ran" : Number(o.order.notBefore) * 1000 <= now ? "due" : "waiting"}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Empty() {
  return (
    <div className="mt-4">
      <h2 className="text-[28px] font-medium tracking-[-0.03em]">No schedules in this browser yet.</h2>
      <p className="mt-2 max-w-[46ch] text-[15px] text-muted">
        Add a dated payout, a recurring payout or a stock buy to a route and each release shows here with its date.
      </p>
      <Link href="/route/" className="btn btn-light mt-6">
        Start a route
      </Link>
    </div>
  );
}

function StaticSchedules() {
  const [routes, setRoutes] = useState<RouteRecord[] | null>(null);
  useEffect(() => {
    routeStore.list().then(setRoutes);
  }, []);
  const rows =
    routes?.flatMap((r) =>
      r.draft.destinations
        .filter((d) => d.schedule.kind !== "now")
        .map((d) => ({ route: r.id, d })),
    ) ?? [];

  return (
    <div className="glass p-6 md:p-8">
      <span className="kicker text-[11px]">Your schedules</span>
      {routes === null ? (
        <div className="mt-5 h-[160px] animate-pulse rounded-[8px] bg-white/5" aria-busy="true" />
      ) : rows.length === 0 ? (
        <Empty />
      ) : (
        <ul className="rows mt-4">
          {rows.map(({ route, d }) => (
            <li key={route + d.id} className="grid grid-cols-[1fr_auto] gap-2 py-3 text-[14px]">
              <span>
                {d.kind === "stock" ? "Buy " : ""}
                <span className="mono">{d.asset}</span> · {CHAIN_NAME[d.chainId]}
              </span>
              <span className="mono text-muted">
                {d.schedule.kind === "recurring" ? `Every ${d.schedule.every} · ${d.schedule.count}` : "Once"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
