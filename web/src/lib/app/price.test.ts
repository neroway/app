import { test } from "node:test";
import assert from "node:assert/strict";
import { PRICE_MAX_AGE_S, priceOf, ROUTE_MAX_USD, RouteTooLarge, routeLimits } from "./price.ts";

const M = { network: "stagenet" as const, node: "self", confirmations: 10, confirmationsHigh: 20, highUsd: 5000 };
const eth = (n: number) => BigInt(Math.round(n * 1e6)) * 10n ** 12n;

test("L3: a route at or under highUsd waits the normal count, above it the high count", () => {
  assert.deepEqual(routeLimits(eth(1), 3000, M), { usd: 3000, confirmations: 10 });
  assert.equal(routeLimits(eth(1.6), 3000, M).confirmations, 10); // $4,800
  assert.equal(routeLimits(eth(2), 3000, M).confirmations, 20); // $6,000
});

test("L3: the browser refuses a route above $100,000", () => {
  assert.equal(routeLimits(eth(33), 3000, M).usd, 99_000);
  assert.throws(() => routeLimits(eth(34), 3000, M), RouteTooLarge); // $102,000
  assert.equal(ROUTE_MAX_USD, 100_000);
});

test("L3: with no price the route waits the high count", () => {
  assert.deepEqual(routeLimits(eth(0.001), null, M), { usd: null, confirmations: 20 });
});

test("L3: a feed answer that is not positive, never set or older than a week gives no price", () => {
  const now = 1_800_000_000;
  assert.equal(priceOf(147189705360n, 8, BigInt(now - 7531), now), 1471.8970536);
  assert.equal(priceOf(0n, 8, BigInt(now), now), null);
  assert.equal(priceOf(-1n, 8, BigInt(now), now), null);
  assert.equal(priceOf(300000000000n, 8, 0n, now), null);
  assert.equal(priceOf(300000000000n, 8, BigInt(now - PRICE_MAX_AGE_S - 1), now), null);
  assert.equal(priceOf(300000000000n, 8, BigInt(now - 125_327), now), 3000);
});
