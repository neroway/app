"use client";
import { useEffect, useState } from "react";
import { burnSource, type BurnReport } from "@/lib/data";
import { short } from "@/lib/format";

const FIELDS: { key: keyof BurnReport; label: string }[] = [
  { key: "feesReceivedEth", label: "Week's budget" },
  { key: "buybackEth", label: "Spent on buyback" },
  { key: "tokensBought", label: "Tokens bought" },
  { key: "tokensBurned", label: "Tokens burned" },
  { key: "burnTx", label: "Burn transaction" },
];

/** Burn #n exactly as the site shows it. Every field is a chain read; before the first report the card says so plainly. */
export function BurnCard({ light = false }: { light?: boolean }) {
  const [reports, setReports] = useState<BurnReport[] | null>(null);
  useEffect(() => {
    burnSource.list().then(setReports);
  }, []);
  const latest = reports?.[0];

  return (
    <div className={light ? "glass-clear p-6 md:p-7" : "glass p-6 md:p-7"}>
      <div className="flex items-center justify-between gap-4">
        <span className="kicker text-[11px]">Weekly report</span>
        <span className="mono text-[12px] opacity-70">{latest ? new Date(latest.weekEnd * 1000).toISOString().slice(0, 10) : "Coming soon"}</span>
      </div>
      <div className="mt-4 flex items-baseline gap-3">
        <span className="text-[56px] font-medium leading-none tracking-[-0.045em]">Burn #{latest ? latest.n : 1}</span>
      </div>
      <ul className="rows mt-6 text-[14.5px]">
        {FIELDS.map((f) => (
          <li key={f.key} className="flex items-baseline justify-between gap-4 py-2.5">
            <span className={light ? "text-cream-muted" : "text-muted"}>{f.label}</span>
            <span className="mono text-[13.5px]">
              {latest && latest[f.key] !== "" ? (f.key === "burnTx" ? <span data-burn-tx={String(latest[f.key])}>{short(String(latest[f.key]), 8, 6)}</span> : <span data-burn={f.key}>{String(latest[f.key])}</span>) : <span className="opacity-45">Coming soon</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className={`mt-5 text-[13.5px] ${light ? "text-cream-muted" : "text-muted"}`}>
        {latest
          ? "Read from the BuybackVault. Every token bought goes to 0x…dEaD in the same transaction."
          : "Report #1 publishes after the first weekly buyback, read straight from the BuybackVault."}
      </p>
    </div>
  );
}
