"use client";
import { useEffect, useState } from "react";
import { snapshot } from "@/lib/data/chain";
import type { ChainSnapshot as Snap } from "@/lib/data";
import { utcClock } from "@/lib/format";
import { chainLabel, runtimeConfig } from "@/lib/runtime";

type Row = { id: number; label: string };

/**
 * Live reads of the chains this host's runtime config lists, through the RPC it lists for each: latest height and gas
 * price, refreshed every 20 s while on screen. The same source the route app reads through, so a host shows only the
 * chains it serves.
 */
export function ChainSnapshot() {
  const [rows, setRows] = useState<Row[]>([]);
  const [via, setVia] = useState("");
  const [snaps, setSnaps] = useState<Record<number, Snap | null | undefined>>({});
  useEffect(() => {
    let alive = true;
    let t: ReturnType<typeof setInterval> | undefined;
    runtimeConfig().then((c) => {
      if (!alive || !c.chains.length) return;
      const list = c.chains.map((ch) => ({ id: ch.id, label: chainLabel(c, ch.id) }));
      setRows(list);
      setVia(c.chains.every((ch) => ch.rpc.startsWith("/")) ? "this site's RPC" : "public RPC");
      const read = () =>
        list.forEach(({ id }) =>
          snapshot(id).then((s) => {
            if (alive) setSnaps((p) => ({ ...p, [id]: s }));
          }),
        );
      read();
      t = setInterval(() => !document.hidden && read(), 20_000);
    });
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!rows.length) return null;
  return (
    <div className="glass p-5 md:p-6">
      <div className="flex items-center justify-between">
        <span className="kicker text-[11px]">Chains, read live</span>
        <span className="mono text-[11px] text-faint">{via}</span>
      </div>
      <ul className="rows mt-4">
        {rows.map(({ id, label }) => {
          const s = snaps[id];
          return (
            <li key={id} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[1.2fr_1fr_0.8fr_0.9fr] sm:items-baseline">
              <span className="text-[14.5px]">{label}</span>
              <span className="mono text-right text-[13px] sm:text-left">
                {s ? `#${s.height.toLocaleString("en-US")}` : s === null ? "Reading again shortly" : "Reading"}
              </span>
              <span className="mono text-[12.5px] text-muted">{s ? `${s.gasGwei < 0.1 ? s.gasGwei.toFixed(4) : s.gasGwei.toFixed(2)} gwei` : ""}</span>
              <span className="mono text-right text-[12px] text-faint">{s ? utcClock(new Date(s.readAt)) : ""}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
