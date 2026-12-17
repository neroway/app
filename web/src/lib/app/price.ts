/**
 * The route's dollar value, for the two spec rules that depend on it: a route above `highUsd` waits
 * `confirmationsHigh` Monero confirmations, and no route carries more than $100,000 (enforced
 * by the browser as well as by the proxy).
 *
 * ETH/USD comes from the chain's own FeedRegistry (ETH is token address 0, the feed SWAP_STOCK prices against), read
 * through the RPC this host lists. A host with no registry, or a registry with no ETH feed, gives no price; the route
 * then waits the higher count and the cap rests on the exchange and the proxy. A price older than a week counts as
 * none. A registry that is listed but does not answer stops signing, so the check never passes by accident. The chain
 * read is in price.browser.ts.
 */
import type { RuntimeConfig } from "../runtime";

export const ROUTE_MAX_USD = 100_000;
/** A feed answer older than this is not used for the estimate. */
export const PRICE_MAX_AGE_S = 7 * 24 * 3600;

export class PriceUnavailable extends Error {
  constructor() {
    super("The ETH price did not load. Nothing was signed; try again in a minute.");
    this.name = "PriceUnavailable";
  }
}

export class RouteTooLarge extends Error {
  constructor() {
    super("One route carries up to $100,000. Lower the amount or split it into two routes.");
    this.name = "RouteTooLarge";
  }
}

/** A feed answer as a price, or null when it is unusable (not positive, never updated, or older than a week). */
export function priceOf(answer: bigint, decimals: number, updatedAt: bigint, nowS: number): number | null {
  if (answer <= 0n || updatedAt <= 0n) return null;
  if (nowS - Number(updatedAt) > PRICE_MAX_AGE_S) return null;
  return Number(answer) / 10 ** decimals;
}

/** The confirmations a route waits for, and its dollar value when a price is known. Throws RouteTooLarge above the cap. */
export function routeLimits(amountWei: bigint, ethUsd: number | null, m: RuntimeConfig["monero"]): { usd: number | null; confirmations: number } {
  if (ethUsd === null) return { usd: null, confirmations: Math.max(m.confirmations, m.confirmationsHigh) };
  const usd = (Number(amountWei) / 1e18) * ethUsd;
  if (usd > ROUTE_MAX_USD) throw new RouteTooLarge();
  return { usd, confirmations: usd > m.highUsd ? Math.max(m.confirmations, m.confirmationsHigh) : m.confirmations };
}
