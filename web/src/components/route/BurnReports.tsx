"use client";
import { useEffect, useState } from "react";
import { burnSource, type BurnReport } from "@/lib/data";
import { short } from "@/lib/format";

/** Every weekly report, newest first, each row read from the BuybackVault's logs. */
export function BurnReports() {
  const [reports, setReports] = useState<BurnReport[] | null>(null);
  useEffect(() => {
    burnSource.list().then(setReports);
  }, []);
  return (
    <>
      <div className="mono mt-5 grid grid-cols-[80px_1fr_1fr_1fr] gap-4 border-t border-line pt-4 text-[12px] text-faint">
        <span>Report</span>
        <span>Week</span>
        <span>ETH spent</span>
        <span className="text-right">Tokens burned</span>
      </div>
      {reports && reports.length > 0 ? (
        <ul className="rows mono mt-2 text-[13px]" aria-label="Burn reports">
          {reports.map((r) => (
            <li key={r.n} className="grid grid-cols-[80px_1fr_1fr_1fr] gap-4 py-3" data-report={r.n}>
              <span>#{r.n}</span>
              <span className="text-muted">
                {new Date(r.weekStart * 1000).toISOString().slice(0, 10)}
                <span className="block text-[11.5px] text-faint">{short(r.burnTx, 8, 6)}</span>
              </span>
              <span>{r.buybackEth}</span>
              <span className="text-right">{r.tokensBurned}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mono mt-4 text-[13px] text-faint">{reports === null ? "Reading the vault" : "Coming soon"}</p>
      )}
    </>
  );
}
