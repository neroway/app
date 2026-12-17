// Mainnet trial (2026-12-15): routes waited hours on an unlock or a check nobody saw. The tab title and a notification say it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { attention, titled } from "./attention.ts";

const route = (id: string, state: string, over: object = {}) =>
  ({
    id,
    state,
    halted: null,
    legA: { status: "waiting", depositTx: null },
    hop: undefined,
    required: 10,
    w1: { confirmations: 0, balance: "0", splitAt: null, splitHash: null, splitFee: null },
    w2: [{ confirmations: 0, legBAt: null }],
    draft: { delay: "under1h", spread: false },
    ...over,
  }) as never;

test("the title says a deposit is due, then how long the route has left", () => {
  assert.equal(attention([route("r1", "LEG_A_OPEN")], true, null, false, 0).prefix, "Deposit due");
  const moving = attention([route("r1", "SPLIT_SENT")], true, null, false, 0);
  assert.match(moving.prefix!, /^about \d+ to \d+ min$/);
  assert.equal(moving.inflight, true);
  assert.equal(attention([route("r0", "DONE")], true, null, false, 0).prefix, null);
});

test("a route that becomes paid is announced once, never on the first read after a load", () => {
  const first = attention([route("r1", "LEG_B_OPEN"), route("r0", "DONE")], true, null, false, 0);
  assert.equal(first.notices.length, 0);
  const paid = attention([route("r1", "PAID"), route("r0", "DONE")], true, first.seen, true, 0);
  assert.deepEqual(paid.notices.map((n) => n.title), ["Your route is paid"]);
  const done = attention([route("r1", "DONE"), route("r0", "DONE")], true, paid.seen, false, 0);
  assert.equal(done.notices.length, 0);
});

test("a locked seed with a route in flight asks for an unlock", () => {
  const before = attention([route("r1", "W2_READY")], true, null, false, 0);
  const locked = attention([], false, before.seen, before.inflight, 0);
  assert.equal(locked.prefix, "Unlock to continue");
  assert.deepEqual(locked.notices.map((n) => n.title), ["Unlock to continue your route"]);
  // Announced once: the next read while still locked stays quiet.
  assert.equal(attention([], false, locked.seen, true, 0).notices.length, 0);
  // Nothing in flight: a locked seed is not news.
  assert.equal(attention([], false, null, false, 0).prefix, null);
});

test("the prefix replaces an earlier one and leaves the page title", () => {
  assert.equal(titled("Route progress · Neroway", "Deposit due"), "(Deposit due) Route progress · Neroway");
  assert.equal(titled("(Deposit due) Route progress · Neroway", "about 10 to 30 min"), "(about 10 to 30 min) Route progress · Neroway");
  assert.equal(titled("(Deposit due) Route progress · Neroway", null), "Route progress · Neroway");
});
