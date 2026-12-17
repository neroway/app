/**
 * How long a route takes, in minutes, for the builder before signing and for each card while it runs.
 *
 * The fixed steps are measured on mainnet  and bounded by Monero's 2 minute block target: the exchange
 * in took about 25 min (route 1, deposit to Monero in W1), the exchange out 11 min (route 1, sweep to payout). Monero
 * outputs unlock after 10 blocks, so W1 and each W2 wait `required` confirmations; that is the floor of every route.
 * The random waits come from the timing choice (planner BANDS) and, with "spread", 6 h or more between W2 wallets.
 */
import { BANDS } from "./planner.ts";
import type { AppRoute } from "./types";
import type { RouteDraft } from "../data/types";
import { moneyInFlight } from "./inflight.ts";

export type Span = [number, number];

const MIN = 60_000;
/** Exchange in: the deposit seen, swapped and paid to W1. */
export const LEG_A_MIN: Span = [10, 30];
/** One Monero confirmation: the 2 minute target, slower stretches included. */
export const BLOCK_MIN: Span = [2, 3];
/** W1 synced and the split sent. */
export const SPLIT_MIN: Span = [1, 5];
/** Exchange out: the W2 sweep seen, swapped and paid to the destination. */
export const LEG_B_MIN: Span = [8, 25];
/** "Spread": each later W2 starts 6 h plus 5 to 60 min after the one before (planner legBDelay). */
const SPREAD_MIN: Span = [6 * 60 + 5, 6 * 60 + 60];

const add = (...spans: Span[]): Span => spans.reduce<Span>((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]);
const times = (n: number, [a, b]: Span): Span => [n * a, n * b];
const band = (ms: [number, number]): Span => [ms[0] / MIN, ms[1] / MIN];

/** From the deposit to the last destination paid, for a route not signed yet. */
export function routeMinutes(delay: RouteDraft["delay"], spread: boolean, split: number, required: number): Span {
  const b = BANDS[delay];
  return add(LEG_A_MIN, times(required, BLOCK_MIN), SPLIT_MIN, band(b.split), times(required, BLOCK_MIN), band(b.legB), LEG_B_MIN, spread ? times(Math.max(0, split - 1), SPREAD_MIN) : [0, 0]);
}

/**
 * What is left of a running route, or null when nothing runs on its own: before the deposit (the route waits for the
 * user), on a provider hold, once halted, refunded or paid, and for scheduled payouts (the escrow's dates show those).
 */
export function minutesLeft(r: Pick<AppRoute, "state" | "halted" | "legA" | "hop" | "required" | "w1" | "w2" | "draft">, now: number): Span | null {
  if (r.halted) return null;
  const order = ["LEG_A_OPEN", "LEG_A_HOP", "LEG_A_PAID", "W1_READY", "SPLIT_SENT", "W2_READY", "LEG_B_OPEN", "LEG_B_REFUNDED"];
  const at = order.indexOf(r.state);
  if (at < 0) return null;
  if (r.state === "LEG_A_OPEN" && !moneyInFlight(r)) return null;
  const b = BANDS[r.draft.delay];
  const spread = r.draft.spread ? times(Math.max(0, r.w2.length - 1), SPREAD_MIN) : ([0, 0] as Span);
  const left = (t: number | null): Span => {
    const m = t === null ? 0 : Math.max(0, (t - now) / MIN);
    return [m, m];
  };
  const parts: Span[] = [];
  if (at <= 1) parts.push(LEG_A_MIN);
  if (at <= 2) parts.push(times(Math.max(0, r.required - (at === 2 ? r.w1.confirmations : 0)), BLOCK_MIN));
  if (at <= 3) parts.push(at === 3 && r.w1.splitAt !== null ? left(r.w1.splitAt) : band(b.split), SPLIT_MIN);
  if (at <= 4) {
    const seen = at === 4 && r.w2.length ? Math.min(...r.w2.map((w) => w.confirmations)) : 0;
    parts.push(times(Math.max(0, r.required - seen), BLOCK_MIN));
  }
  if (at <= 5) {
    const due = r.w2.map((w) => w.legBAt).filter((t): t is number => t !== null);
    parts.push(at === 5 && due.length === r.w2.length && due.length ? left(Math.max(...due)) : add(band(b.legB), spread));
  }
  parts.push(LEG_B_MIN);
  return add(...parts);
}

/** "about 25 to 40 min", "about 1 to 2.5 h": minutes to the nearest 5 under 90 min, then half hours. */
export function spanLabel([lo, hi]: Span): string {
  if (hi < 90) {
    const a = Math.max(5, Math.floor(lo / 5) * 5);
    const b = Math.max(a, Math.ceil(hi / 5) * 5);
    return a === b ? `about ${a} min` : `about ${a} to ${b} min`;
  }
  const h = (m: number, up: boolean) => (up ? Math.ceil(m / 30) : Math.floor(m / 30)) / 2;
  const a = Math.max(0.5, h(lo, false));
  const b = Math.max(a, h(hi, true));
  return a === b ? `about ${a} h` : `about ${a} to ${b} h`;
}
