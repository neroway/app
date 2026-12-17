import type { Metadata } from "next";
import { PageHead } from "@/components/site/PageHead";
import { ScoreExplainer } from "@/components/route/ScoreExplainer";
import { DELAY_LABEL, TIMING_POINTS, type DelayBand } from "@/lib/score";
import { routeMinutes, spanLabel } from "@/lib/app/eta";

export const metadata: Metadata = { title: "Linkability score" };

const RULES = [
  [
    "Timing",
    (Object.keys(DELAY_LABEL) as DelayBand[]).map((k) => `${DELAY_LABEL[k]}, ${spanLabel(routeMinutes(k, false, 2, 10))} from deposit to payout · ${TIMING_POINTS[k]}`).join(" · "),
  ],
  ["Amount fingerprint", "The input has more than 3 significant digits · 15"],
  ["Single matching output", "One payout within 1% of the input minus fees, same asset · 25"],
  ["Knapsack", "A set of payouts sums to the input inside a 6 h window · 15"],
  ["Destination history", "The address has a nonce, a balance or code · 15"],
  ["Destination equals source", "The payout goes back to the sending address · 30"],
  ["Escrow as sender", "A scheduled route pays from the escrow · 5"],
];

export default function ScorePage() {
  return (
    <>
      <PageHead
        kicker="Linkability score"
        title={
          <>
            A number for
            <br />
            how quiet a route is.
          </>
        }
        lead="0 is the quietest route the planner can build, 100 the loudest. The only network reads are the nonce, balance and code of each destination, through the chain's public RPC."
      />
      <div className="mx-auto max-w-[1440px] px-5 pb-20 md:px-8">
        <ScoreExplainer />
        <div className="glass mt-10 p-6 md:p-8">
          <span className="kicker text-[11px]">The rules, as the planner applies them</span>
          <ul className="rows mt-5">
            {RULES.map(([k, v]) => (
              <li key={k} className="grid gap-1 py-3.5 md:grid-cols-[260px_1fr]">
                <span className="text-[15.5px]">{k}</span>
                <span className="mono text-[13px] text-muted">{v}</span>
              </li>
            ))}
          </ul>
          <p className="mono mt-5 text-[12.5px] text-faint">score = min(100, sum) · 0 to 20 Strong · 21 to 45 Fair · above 45 Weak</p>
        </div>
      </div>
    </>
  );
}
