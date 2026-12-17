/**
 * Which routes keep the seed unlocked past the 15 minute auto-lock (the mainnet trial 2026-12-15).
 *
 * Once the user's deposit is on its way, only this browser moves the route on: it reads W1, sends the split, reads
 * each W2 and sweeps it to the exchange out, all with spend keys the lock drops. In mainnet route 1 the lock fired twice on
 * an under-1h route (after leg A, after the split) and the route waited each time for the owner to unlock again. So
 * the runner re-arms the lock while a route has money in flight, and only then:
 *
 * - not before the deposit: a route that waits for the user's deposit waits for the user anyway;
 * - not while a provider holds an order (LEG_A_HELD, LEG_B_HELD): nothing moves until it answers, and the user is told;
 * - not once a route is halted, done, refunded or scheduled (the relayer runs scheduled orders, not the browser);
 * - never against an explicit lock: a locked keystore ignores keepOpen (keystore.worker.ts), so "Lock" still wins.
 */
import type { AppRoute } from "./types";

/** Host B statuses that mean the exchange has seen the deposit (proxy OrderStatus). */
const DEPOSIT_SEEN = ["confirming", "exchanging", "sending", "finished"];

/** States where Monero sits in a route wallet or moves between them, and only the runner moves it on. */
const MOVING = ["LEG_A_HOP", "LEG_A_PAID", "W1_READY", "SPLIT_SENT", "W2_READY", "LEG_B_OPEN", "LEG_B_REFUNDED"];

/** The exchange (or the hop provider) has seen a deposit for this order, wherever it was sent from. */
export const seenByExchange = (status: string) => DEPOSIT_SEEN.includes(status);

export function moneyInFlight(r: Pick<AppRoute, "state" | "halted" | "legA" | "hop">): boolean {
  if (r.halted) return false;
  if (MOVING.includes(r.state)) return true;
  if (r.state !== "LEG_A_OPEN") return false;
  if (r.hop?.some((p) => p.depositTx || p.depositSeen)) return true;
  return !!r.legA && (!!r.legA.depositTx || DEPOSIT_SEEN.includes(r.legA.status));
}

/** How often the runner re-arms the lock while a route has money in flight; far under the 15 minute lock. */
export const KEEP_OPEN_EVERY_MS = 60_000;
