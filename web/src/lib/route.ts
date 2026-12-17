import type { RouteState } from "./data/types";

/** The route as the user sees it: states, in user words. */
export const ROUTE_STEPS: { label: string; states: RouteState[]; detail: string }[] = [
  { label: "Signed", states: ["DRAFT", "SIGNED"], detail: "You pick the source, the destinations and the timing. Scheduled orders are signed in your browser." },
  { label: "Exchange in", states: ["LEG_A_OPEN", "LEG_A_HOP", "LEG_A_PAID"], detail: "An exchange swaps your asset to Monero and pays it into W1, a wallet whose keys this browser made." },
  { label: "W1 confirmed", states: ["W1_READY"], detail: "The browser waits for Monero confirmations on W1, then holds for a random delay." },
  { label: "Split sent", states: ["SPLIT_SENT"], detail: "One Monero transaction moves W1 into one to four W2 wallets, in the amounts the planner chose." },
  { label: "W2 confirmed", states: ["W2_READY"], detail: "Each W2 waits for its own confirmations and its own random delay." },
  { label: "Exchange out", states: ["LEG_B_OPEN"], detail: "Each W2 swaps out through an exchange, paid to the destination or to the route's escrow." },
  { label: "Paid / Scheduled", states: ["PAID", "SCHEDULED", "DONE"], detail: "Immediate payouts land now. Scheduled payouts and stock buys release on the dates you signed." },
];

export function stepIndex(state: RouteState): number {
  const i = ROUTE_STEPS.findIndex((s) => s.states.includes(state));
  return i < 0 ? 0 : i;
}
