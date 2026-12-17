/**
 * Linkability score. Pure and computed in the browser.
 * Points are the spec's proposals ("guess, calibrate later"); change them here only.
 */
import { routeMinutes, spanLabel } from "./app/eta.ts";

export type DelayBand = "under1h" | "1to6h" | "6to24h" | "over24h";

export interface ScoreInput {
  /** Input amount has more than 3 significant digits. */
  exactAmount: boolean;
  /** Number of W2 wallets, 1 to 4. */
  split: 1 | 2 | 3 | 4;
  /** Time from leg A deposit to the first payout. */
  delay: DelayBand;
  /** Payouts spread over more than 6 hours (breaks the knapsack window). */
  spread: boolean;
  /** Some destination has a nonce, a balance or code. */
  destinationHistory: boolean;
  /** Some destination equals the source address. */
  sameAsSource: boolean;
  /** Route pays through the escrow (scheduled, recurring or stock DCA). */
  scheduled: boolean;
  /** The final sweep's fallback address equals the source address. Left out where no fallback exists. */
  fallbackSameAsSource?: boolean;
}

export type Band = "Strong" | "Fair" | "Weak";

export interface ScoreFactor {
  id: "timing" | "amount" | "single" | "knapsack" | "history" | "same" | "escrow" | "fallback";
  label: string;
  rule: string;
  points: number;
}

export interface ScoreResult {
  score: number;
  band: Band;
  factors: ScoreFactor[];
  /** The single change that lowers the score most, or null when nothing would. */
  suggestion: { label: string; saves: number } | null;
}

export const TIMING_POINTS: Record<DelayBand, number> = { under1h: 30, "1to6h": 15, "6to24h": 5, over24h: 0 };
/** The timing choice. The time it gives from deposit to payout is estimated in app/eta.ts (mainnet trial: "Under 1 h" was
 * never reachable, since W1 and each W2 wait 10 Monero confirmations). */
export const DELAY_LABEL: Record<DelayBand, string> = {
  under1h: "Fastest",
  "1to6h": "A few hours",
  "6to24h": "Within a day",
  over24h: "Over a day",
};

export function bandOf(score: number): Band {
  if (score <= 20) return "Strong";
  if (score <= 45) return "Fair";
  return "Weak";
}

export function computeScore(i: ScoreInput): ScoreResult {
  const factors: ScoreFactor[] = [
    { id: "timing", label: "Timing", rule: `${DELAY_LABEL[i.delay]}, ${spanLabel(routeMinutes(i.delay, i.spread, i.split, 10))} from deposit to payout`, points: TIMING_POINTS[i.delay] },
    { id: "amount", label: "Amount fingerprint", rule: "More than 3 significant digits", points: i.exactAmount ? 15 : 0 },
    { id: "single", label: "Single matching output", rule: "One payout equals the input", points: i.split === 1 ? 25 : 0 },
    {
      id: "knapsack",
      label: "Knapsack",
      rule: "Payouts sum to the input inside 6 h",
      points: i.split > 1 && !i.spread ? 15 : 0,
    },
    { id: "history", label: "Destination history", rule: "Nonce, balance or code", points: i.destinationHistory ? 15 : 0 },
    { id: "same", label: "Destination equals source", rule: "Same address", points: i.sameAsSource ? 30 : 0 },
    { id: "escrow", label: "Escrow as sender", rule: "Scheduled route", points: i.scheduled ? 5 : 0 },
    ...(i.fallbackSameAsSource === undefined
      ? []
      : [{ id: "fallback" as const, label: "Fallback equals source", rule: "Final sweep to the source address", points: i.fallbackSameAsSource ? 30 : 0 }]),
  ];
  const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));

  const options: { label: string; next: ScoreInput }[] = [
    { label: "Use a fresh address", next: { ...i, sameAsSource: false, destinationHistory: false, fallbackSameAsSource: i.fallbackSameAsSource === undefined ? undefined : false } },
    { label: "Split into 2", next: { ...i, split: i.split === 1 ? 2 : i.split } },
    { label: "Add delay", next: { ...i, delay: "over24h" } },
    { label: "Spread the payouts", next: { ...i, spread: true } },
    { label: "Round the amount", next: { ...i, exactAmount: false } },
  ];
  let suggestion: ScoreResult["suggestion"] = null;
  for (const o of options) {
    const s = rawScore(o.next);
    const saves = score - Math.min(100, s);
    if (saves > 0 && (!suggestion || saves > suggestion.saves)) suggestion = { label: o.label, saves };
  }
  return { score, band: bandOf(score), factors, suggestion };
}

function rawScore(i: ScoreInput): number {
  return (
    TIMING_POINTS[i.delay] +
    (i.exactAmount ? 15 : 0) +
    (i.split === 1 ? 25 : 0) +
    (i.split > 1 && !i.spread ? 15 : 0) +
    (i.destinationHistory ? 15 : 0) +
    (i.sameAsSource ? 30 : 0) +
    (i.scheduled ? 5 : 0) +
    (i.fallbackSameAsSource ? 30 : 0)
  );
}

/** "more than 3 significant digits". */
export function hasFingerprint(amount: string): boolean {
  const digits = amount.replace(/[^0-9]/g, "").replace(/^0+/, "").replace(/0+$/, "");
  return digits.length > 3;
}

/** Planner defaults: 2 parts, delays 1 to 6 h, round input. */
export const PLANNER_DEFAULTS: ScoreInput = {
  exactAmount: false,
  split: 2,
  delay: "1to6h",
  spread: false,
  destinationHistory: false,
  sameAsSource: false,
  scheduled: false,
};
