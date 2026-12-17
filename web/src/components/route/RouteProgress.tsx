"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { routeStore, type RouteRecord } from "@/lib/data";
import { ROUTE_STEPS, stepIndex } from "@/lib/route";
import { CHAIN_NAME } from "@/lib/chains";
import { utcClock } from "@/lib/format";
import { useRouteApp } from "@/components/app/RouteApp";
import { SeedPanel } from "@/components/app/SeedPanel";
import { SeedRecovery } from "@/components/app/SeedRecovery";
import { RouteCard as AppRouteCard } from "@/components/app/RouteCard";
import { getKeystore } from "@/engine/client";

/** Route progress, following the spec state machine. Reads the routes this browser holds. */
export function RouteProgressList() {
  const app = useRouteApp();
  if (app.on) return <AppRouteList />;
  return <StaticRouteList />;
}

function AppRouteList() {
  const { routes, keystore } = useRouteApp();
  return (
    <div className="grid gap-6">
      <SeedPanel />
      {keystore?.hasSeed && !keystore.unlocked ? null : routes === null ? (
        <div className="glass h-[220px] animate-pulse" aria-busy="true" />
      ) : routes.length === 0 ? (
        <Empty />
      ) : (
        <ul className="grid gap-6" aria-label="Routes">
          {routes.map((r) => (
            <AppRouteCard key={r.id} route={r} />
          ))}
        </ul>
      )}
      {keystore?.unlocked && <SeedRoutes />}
      {keystore?.unlocked && <SeedRecovery />}
    </div>
  );
}

function Empty() {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <div className="glass flex flex-col justify-between p-6 md:p-8">
        <div>
          <span className="kicker text-[11px]">This browser</span>
          <h2 className="mt-3 text-[32px] font-medium tracking-[-0.03em]">No routes here yet.</h2>
          <p className="mt-3 max-w-[44ch] text-[15.5px] text-muted">
            Routes you start in this browser appear here with every state as it happens.
          </p>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/route/" className="btn btn-light">
            Start a route
          </Link>
        </div>
      </div>
      <StepsReference />
    </div>
  );
}

/** The first route keys this seed makes, public values only: the same seed shows the same list on any device. */
function SeedRoutes() {
  const { cfg } = useRouteApp();
  const [rows, setRows] = useState<{ index: number; w1: string; signer: string }[] | null>(null);
  const show = async () => {
    const ks = await getKeystore();
    const out = [];
    for (let i = 0; i < 4; i++) {
      const p = await ks.publicRoute({ index: i, network: cfg!.monero.network, labels: ["W1"] });
      out.push({ index: i, w1: p.monero.W1!.address, signer: p.signer });
    }
    setRows(out);
  };
  return (
    <div className="glass p-6 md:p-8" aria-label="Route keys from this seed">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="kicker text-[11px]">Route keys from this seed</span>
        {!rows && (
          <button className="btn btn-ghost btn-sm" onClick={show}>
            Show route keys
          </button>
        )}
      </div>
      {rows && (
        <ul className="rows mono mt-3 text-[12.5px]">
          {rows.map((r) => (
            <li key={r.index} className="grid gap-1 py-2.5 md:grid-cols-[70px_1fr_360px]" data-route-key={r.index}>
              <span className="text-muted">Route {r.index}</span>
              <span className="break-all" data-w1>{r.w1}</span>
              <span className="break-all text-muted" data-signer>{r.signer}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StaticRouteList() {
  const [routes, setRoutes] = useState<RouteRecord[] | null>(null);
  useEffect(() => {
    routeStore.list().then(setRoutes);
  }, []);

  if (routes === null) return <div className="glass h-[220px] animate-pulse" aria-busy="true" />;

  if (routes.length === 0) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div className="glass flex flex-col justify-between p-6 md:p-8">
          <div>
            <span className="kicker text-[11px]">This browser</span>
            <h2 className="mt-3 text-[32px] font-medium tracking-[-0.03em]">No routes here yet.</h2>
            <p className="mt-3 max-w-[44ch] text-[15.5px] text-muted">
              Routes you start in this browser appear here with every state as it happens.
            </p>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/route/" className="btn btn-light">
              Start a route
            </Link>
          </div>
        </div>
        <StepsReference />
      </div>
    );
  }

  return (
    <ul className="grid gap-6">
      {routes.map((r) => (
        <RouteCard key={r.id} route={r} />
      ))}
    </ul>
  );
}

function StepsReference() {
  return (
    <div className="glass p-6 md:p-8">
      <span className="kicker text-[11px]">How progress reads</span>
      <ol className="mt-5">
        {ROUTE_STEPS.map((s, i) => (
          <li key={s.label} className="relative grid grid-cols-[28px_1fr] gap-4 pb-5 last:pb-0">
            {i < ROUTE_STEPS.length - 1 && <span className="absolute left-[8.5px] top-[22px] h-[calc(100%-16px)] w-px bg-white/10" />}
            <span className="mt-1 grid h-[18px] w-[18px] place-items-center rounded-full border border-white/20">
              <span className="h-1.5 w-1.5 rounded-full bg-white/40" />
            </span>
            <div>
              <h3 className="text-[16px] font-medium">{s.label}</h3>
              <p className="mt-0.5 text-[14px] text-muted">{s.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function RouteCard({ route }: { route: RouteRecord }) {
  const cur = stepIndex(route.state);
  return (
    <li className="glass p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="mono text-[13px]">
          {route.draft.amount} {route.draft.sourceAsset} · {CHAIN_NAME[route.draft.sourceChain]}
        </span>
        {route.nextAt && <span className="mono text-[12px] text-muted">Next step {utcClock(new Date(route.nextAt * 1000))}</span>}
      </div>
      <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {ROUTE_STEPS.map((s, i) => (
          <li key={s.label} aria-current={i === cur ? "step" : undefined} className={`rounded-[8px] border px-3 py-2.5 text-[13px] ${i < cur ? "border-mint/40 text-ink" : i === cur ? "border-ember text-ink" : "border-line text-faint"}`}>
            {s.label}
          </li>
        ))}
      </ol>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[route.w1, ...route.w2].map((w) => (
          <div key={w.label} className="rounded-[8px] border border-line px-3 py-2.5">
            <span className="mono text-[12px] text-muted">{w.label}</span>
            <span className="mono mt-1 block text-[13px]">{w.confirmations !== null && w.required !== null ? `${w.confirmations} / ${w.required}` : "Waiting"}</span>
          </div>
        ))}
      </div>
    </li>
  );
}
