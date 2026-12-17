/**
 * Exchange leg rules the runner applies, kept free of browser APIs so they run under node --test.
 *
 * M4: an order is opened on host A once. Its answer is kept on the route record before host B is read, so a host B
 * outage retries only the read of that same order, with backoff; a disagreement stops the route and opens
 * nothing new.
 * M7: host B saying "refunded" never ends a leg by itself. Leg A ends refunded only when W1, read up to the node's
 * height, is still empty half an hour after the report, or when the user confirms; leg B only when the Monero is back
 * in its W2.
 */
import { ExchangeMismatch, type OrderRequest } from "./exchange.ts";
import type { ExchangeLeg, PendingOrder } from "./types";

/** Host B reads after an outage wait 20 s, 40 s, 80 s and so on, up to 10 minutes. */
export function backoff(tries: number): number {
  return Math.min(600_000, 20_000 * 2 ** Math.max(0, tries - 1));
}

/** Host B has not answered for this order yet; the read is retried at `retryAt`, and no new order is opened. */
export class HostBWaiting extends Error {
  readonly pending: PendingOrder;
  constructor(pending: PendingOrder) {
    super(`Exchange host B did not answer; reading order ${pending.a.orderId} again at ${new Date(pending.retryAt).toISOString().slice(11, 19)} UTC. No new order is opened.`);
    this.name = "HostBWaiting";
    this.pending = pending;
  }
}

export interface LegIo {
  /** Opens the order on host A and checks it against the request (exchange.createOnA). */
  create(o: OrderRequest): Promise<ExchangeLeg>;
  /** Reads the same order on host B and applies APP-5 (exchange.verifyOnB). */
  verify(o: OrderRequest, a: ExchangeLeg): Promise<ExchangeLeg>;
  /** Puts the pending order on the route record and writes the record, before host B is read. */
  keep(p: PendingOrder): Promise<void>;
}

/**
 * One step of opening a leg. `pending` is what the record holds from an earlier tick (or nothing). Returns the order
 * both hosts agree on; throws HostBWaiting while host B is out (the caller writes the record, which now holds the
 * next retry time), and ExchangeMismatch when the hosts or the request disagree (the caller stops the route).
 */
export async function openLeg(pending: PendingOrder | null | undefined, request: OrderRequest, io: LegIo, now: number): Promise<ExchangeLeg> {
  let p = pending ?? null;
  if (!p) {
    const a = await io.create(request);
    p = { request, a, tries: 0, retryAt: 0 };
    await io.keep(p);
  }
  if (now < p.retryAt) throw new HostBWaiting(p);
  try {
    return await io.verify(p.request, p.a);
  } catch (e) {
    if (e instanceof ExchangeMismatch) throw e;
    p.tries++;
    p.retryAt = now + backoff(p.tries);
    throw new HostBWaiting(p);
  }
}

/** After host B reports a leg A refund, W1 stays watched this long before its silence counts as evidence. */
export const REFUND_WATCH_MS = 30 * 60_000;

export interface W1View {
  phase: string;
  incoming: number;
  height: number;
  daemonHeight: number;
}

/** True when a reported leg A refund may close the route: W1 fully read, still empty, half an hour after the report. */
export function legARefundSettled(w1: W1View | null, reportedAt: number, now: number): boolean {
  if (!w1 || w1.phase !== "ready" || w1.incoming > 0) return false;
  if (w1.height < w1.daemonHeight - 1) return false;
  return now - reportedAt >= REFUND_WATCH_MS;
}

/** True when a W2 holds Monero again after its exchange out was reported refunded: one more incoming than before. */
export function legBRefundBack(w2: { balance: string; incoming: number }, refundsSoFar: number): boolean {
  return BigInt(w2.balance) > 0n && w2.incoming > 1 + refundsSoFar;
}
