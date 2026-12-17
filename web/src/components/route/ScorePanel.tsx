"use client";
import type { ScoreResult } from "@/lib/score";
import { BAND_COLOR, ScoreRing } from "@/components/landing/ScoreRing";

/** The score as the app shows it: ring, band, every spec factor with its points, the one change that helps most. */
export function ScorePanel({ result, title = "Linkability score", compact = false }: { result: ScoreResult; title?: string; compact?: boolean }) {
  return (
    <div className="glass glass-ember p-5 md:p-6">
      <div className="flex items-center justify-between">
        <span className="kicker text-[11px]">{title}</span>
        <span className="chip" style={{ color: BAND_COLOR[result.band] }}>
          {result.band}
        </span>
      </div>
      <div className={`mt-5 flex gap-6 ${compact ? "flex-row items-start" : "flex-col items-start sm:flex-row"}`}>
        <ScoreRing score={result.score} band={result.band} size={compact ? 104 : 132} />
        <ul className="rows w-full flex-1 text-[13.5px]">
          {result.factors.map((f) => (
            <li key={f.id} className="flex items-baseline justify-between gap-4 py-2">
              <span className="min-w-0">
                <span className={f.points ? "text-ink" : "text-muted"}>{f.label}</span>
                {!compact && <span className="block text-[12px] text-faint">{f.rule}</span>}
              </span>
              <span className={`mono ${f.points ? "text-ember-soft" : "text-faint"}`}>{f.points ? `+${f.points}` : "0"}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-4 flex items-center justify-between gap-4 border-t border-line pt-4 text-[14px]">
        <span className="text-muted">Best change</span>
        {result.suggestion ? (
          <span>
            {result.suggestion.label} <span className="mono text-mint">−{result.suggestion.saves}</span>
          </span>
        ) : (
          <span className="text-mint">This route is as quiet as the planner can make it</span>
        )}
      </div>
    </div>
  );
}
