// one provider order per leg whatever host B does, and no refund on host B's word alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backoff, HostBWaiting, legARefundSettled, legBRefundBack, openLeg, REFUND_WATCH_MS, type LegIo } from "./legs.ts";
import { ExchangeMismatch, type OrderRequest } from "./exchange.ts";
import type { ExchangeLeg, PendingOrder } from "./types.ts";

const REQ: OrderRequest = { provider: "changenow", from: "eth@46630", to: "xmr", amount: "1000", payout: "5Bw1", refund: "0x1111111111111111111111111111111111111111", markupBps: 50 };
const A: ExchangeLeg = { orderId: "o1", depositAddress: "0x2222222222222222222222222222222222222222", depositAmount: "1000", payout: "5Bw1", refund: REQ.refund, from: REQ.from, to: REQ.to, status: "waiting", payinHash: null, payoutHash: null, amountOut: null };

/** A fake exchange: host B fails `downFor` reads, or disagrees; counts every create and every write. */
function io(opts: { downFor?: number; mismatch?: boolean } = {}) {
  const n = { create: 0, verify: 0, keep: 0 };
  let stored: PendingOrder | null = null;
  const x: LegIo = {
    async create() {
      n.create++;
      return { ...A, orderId: `o${n.create}` };
    },
    async verify(_o, a) {
      n.verify++;
      if (opts.mismatch) throw new ExchangeMismatch(["hosts depositAddress"]);
      if (n.verify <= (opts.downFor ?? 0)) throw new TypeError("fetch failed");
      return { ...a, status: "waiting" };
    },
    async keep(p) {
      n.keep++;
      stored = p;
    },
  };
  return { x, n, stored: () => stored };
}

test("M4 host A's answer is written before host B is read", async () => {
  const f = io();
  const leg = await openLeg(null, REQ, f.x, 0);
  assert.equal(leg.orderId, "o1");
  assert.deepEqual(f.n, { create: 1, verify: 1, keep: 1 });
});

test("M4 a host B outage retries only the read of the same order, with backoff", async () => {
  const f = io({ downFor: 3 });
  let now = 1_000_000;
  let pending: PendingOrder | null = null;
  let leg: ExchangeLeg | null = null;
  for (let tick = 0; tick < 200 && !leg; tick++, now += 10_000) {
    try {
      leg = await openLeg(pending, REQ, f.x, now);
    } catch (e) {
      assert.ok(e instanceof HostBWaiting, String(e));
      pending = f.stored();
    }
  }
  assert.ok(leg);
  assert.equal(f.n.create, 1, "one provider order in all");
  assert.equal(f.n.verify, 4, "host B read only when its retry time came");
  assert.equal(leg!.orderId, "o1");
  assert.deepEqual([1, 2, 3, 6].map(backoff), [20_000, 40_000, 80_000, 600_000]);
});

test("M4 a disagreement stops at once and opens no new order on later ticks", async () => {
  const f = io({ mismatch: true });
  await assert.rejects(openLeg(null, REQ, f.x, 0), ExchangeMismatch);
  // The runner marks the route halted and never ticks it again; even if it did, the pending order is reused.
  await assert.rejects(openLeg(f.stored(), REQ, f.x, 10_000), ExchangeMismatch);
  assert.equal(f.n.create, 1);
});

const W1 = { phase: "ready", incoming: 0, height: 100, daemonHeight: 100 };

test("M7 host B's refund alone does not close leg A: W1 must be read to the tip and stay empty for 30 minutes", () => {
  const t0 = 5_000_000;
  assert.equal(legARefundSettled(W1, t0, t0), false, "too early");
  assert.equal(legARefundSettled(W1, t0, t0 + REFUND_WATCH_MS - 1), false);
  assert.equal(legARefundSettled(W1, t0, t0 + REFUND_WATCH_MS), true);
  assert.equal(legARefundSettled({ ...W1, incoming: 1 }, t0, t0 + REFUND_WATCH_MS * 4), false, "W1 received Monero");
  assert.equal(legARefundSettled({ ...W1, height: 90 }, t0, t0 + REFUND_WATCH_MS * 4), false, "W1 still syncing");
  assert.equal(legARefundSettled({ ...W1, phase: "syncing" }, t0, t0 + REFUND_WATCH_MS * 4), false);
  assert.equal(legARefundSettled(null, t0, t0 + REFUND_WATCH_MS * 4), false, "no W1 reading");
});

test("M7 leg B counts as refunded only when the Monero is back in W2", () => {
  assert.equal(legBRefundBack({ balance: "0", incoming: 1 }, 0), false, "swept, nothing back");
  assert.equal(legBRefundBack({ balance: "500", incoming: 1 }, 0), false, "only the split output");
  assert.equal(legBRefundBack({ balance: "500", incoming: 2 }, 0), true);
  assert.equal(legBRefundBack({ balance: "500", incoming: 2 }, 1), false, "the second refund needs a third output");
});
