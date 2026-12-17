// Mainnet trial (2026-12-15): routes ran for hours and the builder said "First payout after < 1 h". The estimate (eta.ts) tells
// the user before signing and on each card how long a route takes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { minutesLeft, routeMinutes, spanLabel } from "./eta.ts";

test("the fastest timing takes one to two and a half hours, floored by 2 x 10 Monero confirmations", () => {
  const s = routeMinutes("under1h", false, 2, 10);
  assert.ok(s[0] >= 59 && s[0] <= 61, String(s[0]));
  assert.ok(s[1] >= 125 && s[1] <= 130, String(s[1]));
  assert.equal(spanLabel(s), "about 1 to 2.5 h");
  // More confirmations (a large route) take longer.
  assert.ok(routeMinutes("under1h", false, 2, 20)[0] > s[0]);
});

test("each timing choice adds its own wait, and spread adds 6 h per later W2", () => {
  const fast = routeMinutes("under1h", false, 2, 10);
  const few = routeMinutes("1to6h", false, 2, 10);
  const day = routeMinutes("6to24h", false, 2, 10);
  const over = routeMinutes("over24h", false, 2, 10);
  assert.ok(fast[1] < few[1] && few[1] < day[1] && day[1] < over[1]);
  assert.equal(spanLabel(few), "about 1.5 to 5.5 h");
  const spread = routeMinutes("under1h", true, 3, 10);
  assert.ok(spread[0] - fast[0] >= 2 * 365);
});

const route = (over: object) =>
  ({
    state: "LEG_A_OPEN",
    halted: null,
    legA: { status: "waiting", depositTx: null },
    hop: undefined,
    required: 10,
    w1: { confirmations: 0, balance: "0", splitAt: null, splitHash: null, splitFee: null },
    w2: [
      { confirmations: 0, legBAt: null },
      { confirmations: 0, legBAt: null },
    ],
    draft: { delay: "under1h", spread: false },
    ...over,
  }) as never;

test("nothing is counted down while the route waits for the user, a provider or is over", () => {
  assert.equal(minutesLeft(route({}), 0), null);
  for (const state of ["SIGNED", "LEG_A_HELD", "LEG_B_HELD", "PAID", "DONE", "SCHEDULED", "LEG_A_REFUNDED"])
    assert.equal(minutesLeft(route({ state }), 0), null, state);
  assert.equal(minutesLeft(route({ state: "SPLIT_SENT", halted: "APP-5" }), 0), null);
});

test("the time left shrinks as the route moves and reads the planned waits once they are set", () => {
  const now = 1_000_000;
  const sent = minutesLeft(route({ legA: { status: "confirming", depositTx: "0x1" } }), now)!;
  const paid = minutesLeft(route({ state: "LEG_A_PAID", w1: { confirmations: 6, splitAt: null } }), now)!;
  const split = minutesLeft(route({ state: "SPLIT_SENT", w2: [{ confirmations: 9, legBAt: null }, { confirmations: 4, legBAt: null }] }), now)!;
  const ready = minutesLeft(route({ state: "W2_READY", w2: [{ confirmations: 10, legBAt: now + 3 * 60_000 }, { confirmations: 10, legBAt: now + 2 * 60_000 }] }), now)!;
  const out = minutesLeft(route({ state: "LEG_B_OPEN" }), now)!;
  assert.ok(sent[1] > paid[1] && paid[1] > split[1] && split[1] > ready[1] && ready[1] > out[1]);
  // SPLIT_SENT counts the slowest W2: 6 confirmations left.
  assert.ok(split[0] >= 6 * 2);
  // W2_READY waits for the last planned exchange out (3 min), then the exchange.
  assert.deepEqual(ready, [3 + 8, 3 + 25]);
  assert.deepEqual(out, [8, 25]);
  // A hop route counts once a piece is sent.
  assert.ok(minutesLeft(route({ legA: null, hop: [{ depositTx: "0xabc" }] }), now));
});

test("labels round to 5 minutes, then to half hours", () => {
  assert.equal(spanLabel([8, 25]), "about 5 to 25 min");
  assert.equal(spanLabel([0, 2]), "about 5 min");
  assert.equal(spanLabel([61, 128]), "about 1 to 2.5 h");
});
