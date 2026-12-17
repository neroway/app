// route writes are patches onto the stored record and never move a route backwards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardedMutation, mergeRoute, STATE_RANK, syncInto } from "./merge.ts";
import type { AppRoute } from "./types.ts";

function route(): AppRoute {
  return {
    id: "r0", index: 0, createdAt: 1, state: "LEG_A_OPEN",
    draft: { sourceChain: 46630, sourceAsset: "ETH", amount: "0.1", destinations: [], split: 2, delay: "1to6h", spread: false, fallback: "" } as unknown as AppRoute["draft"],
    source: { chainId: 46630, address: "0x1111111111111111111111111111111111111111", asset: "ETH", amountWei: "100" },
    signer: "0x01", salt: "0x02", monero: { W1: "5B" }, network: "stagenet", restoreHeight: 1, required: 10,
    legA: { orderId: "o1", depositAddress: "0xd", depositAmount: "100", payout: "5B", refund: "0x1", from: "eth@46630", to: "xmr", status: "waiting", payinHash: null, payoutHash: null, amountOut: null, depositTx: null },
    w1: { confirmations: 0, balance: "0", splitAt: null, splitHash: null, splitFee: null },
    w2: [{ label: "W2a", destinationId: "d1", chainId: 46630, amount: null, legBAt: null, confirmations: 0, legB: null, sweepHashes: [], done: false }],
    escrows: [], log: [{ t: 1, state: "SIGNED", msg: "signed" }], nextAt: null, error: null,
  } as AppRoute;
}

test("M3 the runner's status write keeps a deposit hash the page wrote meanwhile", () => {
  const base = route();
  const next = structuredClone(base);
  next.legA!.status = "confirming"; // the runner, from a snapshot taken before the deposit
  next.log.push({ t: 3, state: "LEG_A_OPEN", msg: "Exchange in: confirming" });
  const cur = guardedMutation(base, (r) => {
    r.legA!.depositTx = "0xdead";
    r.log.push({ t: 2, state: "LEG_A_OPEN", msg: "Deposit sent" });
  });
  const out = mergeRoute(base, next, cur)!;
  assert.equal(out.legA!.depositTx, "0xdead", "the deposit stays recorded, so the deposit button never comes back");
  assert.equal(out.legA!.status, "confirming");
  assert.deepEqual(out.log.map((l) => l.msg), ["signed", "Deposit sent", "Exchange in: confirming"]);
});

test("M3 a writer whose snapshot is behind the stored state is dropped", () => {
  const base = route();
  const next = structuredClone(base);
  next.legA!.status = "waiting";
  const cur = { ...structuredClone(base), state: "LEG_A_PAID" as const };
  assert.equal(mergeRoute(base, next, cur), null);
});

test("M3 no write moves a route backwards along the state order", () => {
  const cur = { ...route(), state: "W1_READY" as const };
  const next = { ...structuredClone(cur), state: "LEG_A_OPEN" as const };
  assert.equal(mergeRoute(cur, next, cur), null);
  assert.throws(() => guardedMutation(cur, (r) => (r.state = "SIGNED")), /moved on/);
  assert.ok(STATE_RANK.DONE > STATE_RANK.SCHEDULED && STATE_RANK.LEG_A_PAID > STATE_RANK.LEG_A_HELD);
});

test("M3 a recorded deposit cannot be cleared by a mutation either", () => {
  const cur = guardedMutation(route(), (r) => (r.legA!.depositTx = "0xdead"));
  assert.throws(() => guardedMutation(cur, (r) => (r.legA!.depositTx = null)), /already recorded/);
  assert.equal(cur.rev, 1);
});

test("M3 a commit keeps references a step holds into the record", () => {
  const r = route();
  const w = r.w2[0];
  const stored = structuredClone(r);
  stored.w2[0].legBAt = 42;
  stored.rev = 7;
  syncInto(r as unknown as Record<string, unknown>, stored as unknown as Record<string, unknown>);
  assert.equal(r.w2[0], w);
  assert.equal(w.legBAt, 42);
  assert.equal(r.rev, 7);
});
