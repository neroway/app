// mainnet route 1 (2026-12-15): the 15 minute auto-lock stalled a running route twice. The runner keeps the seed open
// only while a route has money in flight (inflight.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { KEEP_OPEN_EVERY_MS, moneyInFlight } from "./inflight.ts";

const legA = (status: string, depositTx: `0x${string}` | null = null) =>
  ({ orderId: "cn-1", depositAddress: "0x1", depositAmount: "1", payout: "4", refund: "0x2", from: "eth@4663", to: "xmr", status, payinHash: null, payoutHash: null, amountOut: null, depositTx }) as never;

test("money in flight: every state where only the runner moves the Monero on", () => {
  for (const state of ["LEG_A_HOP", "LEG_A_PAID", "W1_READY", "SPLIT_SENT", "W2_READY", "LEG_B_OPEN", "LEG_B_REFUNDED"])
    assert.equal(moneyInFlight({ state, halted: null, legA: legA("finished"), hop: undefined } as never), true, state);
});

test("no keep-open before the deposit, on a provider hold, or once the route is over", () => {
  for (const state of ["DRAFT", "SIGNED", "LEG_A_HELD", "LEG_B_HELD", "PAID", "SCHEDULED", "DONE", "LEG_A_REFUNDED"])
    assert.equal(moneyInFlight({ state, halted: null, legA: legA("finished", "0xabc"), hop: undefined } as never), false, state);
  // Leg A open, nothing sent yet: the route waits for the user, who is there to unlock.
  assert.equal(moneyInFlight({ state: "LEG_A_OPEN", halted: null, legA: legA("waiting"), hop: undefined } as never), false);
  assert.equal(moneyInFlight({ state: "LEG_A_OPEN", halted: null, legA: null, hop: undefined } as never), false);
  assert.equal(moneyInFlight({ state: "LEG_A_OPEN", halted: null, legA: legA("failed"), hop: undefined } as never), false);
});

test("leg A counts once the deposit is sent from the card or seen by the exchange", () => {
  assert.equal(moneyInFlight({ state: "LEG_A_OPEN", halted: null, legA: legA("waiting", "0x13a9"), hop: undefined } as never), true);
  for (const status of ["confirming", "exchanging", "sending", "finished"])
    assert.equal(moneyInFlight({ state: "LEG_A_OPEN", halted: null, legA: legA(status), hop: undefined } as never), true, status);
  // Hop route: one piece sent is enough.
  const hop = [{ depositTx: null }, { depositTx: "0xdef" }] as never;
  assert.equal(moneyInFlight({ state: "LEG_A_OPEN", halted: null, legA: null, hop } as never), true);
});

test("a halted route never keeps the seed open", () => {
  assert.equal(moneyInFlight({ state: "SPLIT_SENT", halted: "APP-5 mismatch", legA: legA("finished"), hop: undefined } as never), false);
});

test("the re-arm runs well inside the 15 minute lock", () => {
  assert.ok(KEEP_OPEN_EVERY_MS * 5 <= 15 * 60_000);
});
