"use client";
import { useMemo, useState } from "react";
import { computeScore, DELAY_LABEL, PLANNER_DEFAULTS, type DelayBand, type ScoreInput } from "@/lib/score";
import { ScorePanel } from "./ScorePanel";
import { Seg, Switch } from "./Controls";

/** Move a control, watch the score answer. Same formula the route builder uses. */
export function ScoreExplainer() {
  const [s, set] = useState<ScoreInput>(PLANNER_DEFAULTS);
  const result = useMemo(() => computeScore(s), [s]);
  const up = <K extends keyof ScoreInput>(k: K, v: ScoreInput[K]) => set((p) => ({ ...p, [k]: v }));

  return (
    <div className="mt-14 grid gap-6 lg:grid-cols-[1fr_1.05fr]">
      <div className="glass p-5 md:p-6">
        <span className="kicker text-[11px]">Your route</span>
        <div className="mt-5 grid gap-5">
          <div>
            <span className="label">Amount</span>
            <Seg
              label="Amount"
              value={s.exactAmount ? "exact" : "round"}
              onChange={(v) => up("exactAmount", v === "exact")}
              options={[
                { value: "round", label: "Round · 0.5" },
                { value: "exact", label: "Exact · 0.4837" },
              ]}
            />
          </div>
          <div>
            <span className="label">Split into W2 wallets</span>
            <Seg label="Split" value={s.split} onChange={(v) => up("split", v)} options={[1, 2, 3, 4].map((n) => ({ value: n as 1 | 2 | 3 | 4, label: String(n) }))} />
          </div>
          <div>
            <span className="label">Timing</span>
            <Seg
              label="Timing"
              value={s.delay}
              onChange={(v) => up("delay", v as DelayBand)}
              options={(Object.keys(DELAY_LABEL) as DelayBand[]).map((k) => ({ value: k, label: DELAY_LABEL[k] }))}
            />
          </div>
          <div className="rows">
            <Switch checked={s.spread} onChange={(v) => up("spread", v)} label={"Spread payouts over more than 6\u00a0h"} />
            <Switch
              checked={!s.destinationHistory}
              onChange={(v) => up("destinationHistory", !v)}
              label="Fresh destination"
              hint="No transactions, no balance, no code"
            />
            <Switch checked={s.sameAsSource} onChange={(v) => up("sameAsSource", v)} label="Destination equals source" />
            <Switch checked={s.scheduled} onChange={(v) => up("scheduled", v)} label="Scheduled through the escrow" />
          </div>
        </div>
      </div>
      <div>
        <ScorePanel result={result} />
        <p className="mono mt-4 text-[12px] leading-relaxed text-faint">
          score = min(100, Σ factors) · 0 to 20 Strong · 21 to 45 Fair · 46 to 100 Weak · computed in this browser
        </p>
      </div>
    </div>
  );
}
