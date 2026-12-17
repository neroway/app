// Planner rules: APP-7 split shape, W2 assignment, order rule (exact amounts, sweep last). node --test src/lib/app/planner.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { assignW2, splitAmounts, planOrders, xmrAtLegB, xmrNominalAtLegB, payoutCount, KIND, MAX_UINT, MAX_STOCK_ORDER_WEI, SPLIT_RESERVE, SWEEP_FEE, rescueIndex, type Assignment } from "./planner.ts";
import type { Destination } from "../data/types.ts";

const dest = (id: string, share: number, kind: Destination["kind"] = "send", schedule: Destination["schedule"] = { kind: "now", startsAt: null, every: null, count: null }): Destination => ({
  id, kind, chainId: 4663, asset: kind === "stock" ? "NVDA" : "ETH", address: "0x1111111111111111111111111111111111111111", share, schedule,
});

function lcg(seed: number) {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test("APP-7: with split chosen no output is within 1% of input minus fees (2,000 random plans)", () => {
  const rand = lcg(7);
  for (let n = 0; n < 2000; n++) {
    const split = (2 + Math.floor(rand() * 3)) as 2 | 3 | 4;
    const nd = 1 + Math.floor(rand() * Math.min(split, 3));
    const shares = nd === 1 ? [100] : nd === 2 ? [50, 50] : [40, 30, 30];
    const dests = shares.map((s, i) => dest("d" + i, s));
    const a = assignW2({ destinations: dests, split });
    const spendable = BigInt(Math.floor(1e9 + rand() * 9e12));
    const reserve = 1_000_000_000n;
    const out = splitAmounts(spendable, a, dests, reserve, rand);
    const budget = spendable - reserve;
    let total = 0n;
    for (const v of out.values()) {
      assert.ok(v > 0n);
      assert.ok(v * 100n < budget * 99n, "single output too close to input");
      total += v;
    }
    assert.ok(total <= budget);
    assert.equal(out.size, a.length);
  }
});

test("assignment: every destination gets a W2, extras go to the largest share, at most four", () => {
  const a = assignW2({ destinations: [dest("x", 70), dest("y", 30)], split: 4 });
  const per = (id: string) => a.filter((w: Assignment) => w.destinationId === id).length;
  assert.equal(a.length, 4);
  assert.ok(per("x") >= 2 && per("y") >= 1);
  assert.deepEqual(a.map((w: Assignment) => w.label), ["W2a", "W2b", "W2c", "W2d"]);
  assert.throws(() => assignW2({ destinations: [1, 2, 3, 4, 5].map((i) => dest("d" + i, 20)), split: 2 }));
});

test("orders: exact amounts, whole balance only in the final sweep, sweep after every expiry", () => {
  const now = 1_800_000_000;
  const dests = [
    dest("a", 50, "send", { kind: "recurring", startsAt: null, every: "week", count: 4 }),
    dest("b", 50, "stock", { kind: "now", startsAt: null, every: null, count: null }),
  ];
  const orders = planOrders({
    salt: ("0x" + "ab".repeat(32)) as `0x${string}`,
    firstIndex: 0,
    dests,
    expectedWei: new Map([["a", 10n ** 17n], ["b", 10n ** 17n]]),
    tokens: { relayerFeeWei: 10n ** 13n, stockAddress: () => "0x2222222222222222222222222222222222222222" },
    fallback: "0x3333333333333333333333333333333333333333",
    signedAt: now,
  });
  assert.equal(orders.length, 6);
  const sweep = orders.at(-1)!.order;
  assert.equal(sweep.kind, KIND.SWEEP);
  assert.equal(sweep.amount, MAX_UINT);
  for (const o of orders.slice(0, -1)) {
    assert.notEqual(o.order.amount, MAX_UINT);
    assert.ok(BigInt(sweep.notBefore) > BigInt(o.order.expiry));
    assert.ok(o.order.maxSlippageBps <= 1000);
  }
  assert.deepEqual(orders.map((o) => o.order.index), [0, 1, 2, 3, 4, 5]);
  const sent = orders.slice(0, 4).reduce((s, o) => s + BigInt(o.order.amount) + BigInt(o.order.relayerFee), 0n);
  assert.ok(sent <= (10n ** 17n * 9n) / 10n);
  assert.equal(orders[4].order.kind, KIND.SWAP_STOCK);
});

test("rescue indices come from the top", () => {
  assert.equal(rescueIndex(new Set()), 255);
  assert.equal(rescueIndex(new Set([255, 254])), 253);
});

test("escrow orders are sized from what reaches leg B, never above it (2,000 random plans)", () => {
  const rand = lcg(11);
  for (let n = 0; n < 2000; n++) {
    const split = (2 + Math.floor(rand() * 3)) as 2 | 3 | 4;
    const nd = 1 + Math.floor(rand() * Math.min(split, 3));
    const shares = nd === 1 ? [100] : nd === 2 ? [60, 40] : [50, 30, 20];
    const dests = shares.map((sh, i) => dest("d" + i, sh, "stock"));
    const a = assignW2({ destinations: dests, split });
    const xmr = BigInt(Math.floor(3e8 + rand() * 5e12));
    const out = splitAmounts(xmr, a, dests, SPLIT_RESERVE, rand);
    for (const d of dests) {
      const mine = a.filter((x) => x.destinationId === d.id);
      const deposited = mine.reduce((s, x) => s + out.get(x.label)! - SWEEP_FEE, 0n);
      assert.ok(xmrAtLegB(xmr, d.share, mine.length) <= deposited, `plan ${n} ${d.id}`);
      // the quoted payout is what the W2 wallets carry before rounding, never below what they deposit.
      assert.ok(deposited <= xmrNominalAtLegB(xmr, d.share, mine.length), `nominal ${n} ${d.id}`);
    }
  }
});

// Test simulator rate: 0.01 XMR per ETH, so one piconero buys 1e8 wei; leg B pays pro rata to what it receives.
const WEI_PER_PICO = 100_000_000n;
const FEE = 20_000_000_000_000n;
const NOW = 1_797_000_000;
const STAGE_L_XMR = 497_500_000n; // leg A of a 0.05 ETH route, as paid in the stage L stock walk

/** Least wei the legs B of one destination pay into the escrow over many random splits of the same W1 balance. */
function minDeposit(xmr: bigint, d: Destination, split: 2 | 3 | 4, seed: number): bigint {
  const rand = lcg(seed);
  const a = assignW2({ destinations: [d], split });
  let least = -1n;
  for (let n = 0; n < 2000; n++) {
    const out = splitAmounts(xmr, a, [d], SPLIT_RESERVE, rand);
    const wei = a.reduce((s, x) => s + (out.get(x.label)! - SWEEP_FEE) * WEI_PER_PICO, 0n);
    if (least < 0n || wei < least) least = wei;
  }
  return least;
}

function ordersFor(d: Destination, xmr: bigint, split: number) {
  const w2 = assignW2({ destinations: [d], split: split as 2 | 3 | 4 }).length;
  return planOrders({
    salt: ("0x" + "cd".repeat(32)) as `0x${string}`,
    firstIndex: 0,
    dests: [d],
    expectedWei: new Map([[d.id, xmrAtLegB(xmr, d.share, w2) * WEI_PER_PICO]]),
    tokens: { relayerFeeWei: FEE, stockAddress: () => "0x2222222222222222222222222222222222222222" },
    fallback: "0x3333333333333333333333333333333333333333",
    signedAt: NOW,
  });
}

test("(a) stage L stock buy: the SWAP_STOCK order runs against the least deposit of 2,000 splits", () => {
  const d = dest("s", 100, "stock");
  const orders = ordersFor(d, STAGE_L_XMR, 2);
  const buy = orders.find((o) => o.order.kind === KIND.SWAP_STOCK)!.order;
  const least = minDeposit(STAGE_L_XMR, d, 2, 21);
  // Strictly below: the escrow refuses an order for the whole balance.
  assert.ok(BigInt(buy.amount) + BigInt(buy.relayerFee) < least, `${buy.amount} + fee against ${least}`);
  // The first stage L walk signed 0.0449 ETH against a 0.022918 ETH deposit; the new order fits that deposit.
  assert.ok(BigInt(buy.amount) + FEE < 22_918_000_000_000_000n);
  assert.ok(xmrAtLegB(250_000_000n, 100, 2) <= 0n);
});

test("(b) DCA of 3 releases: the third release still runs against the least deposit", () => {
  for (const [xmr, split] of [[STAGE_L_XMR, 2], [STAGE_L_XMR * 4n, 3], [50_000_000_000n, 4]] as const) {
    const d = dest("p", 100, "send", { kind: "recurring", startsAt: null, every: "day", count: 3 });
    const releases = ordersFor(d, xmr, split).filter((o) => o.order.kind === KIND.SEND);
    assert.equal(releases.length, 3);
    let left = minDeposit(xmr, d, split, 31);
    for (const [i, r] of releases.entries()) {
      const cost = BigInt(r.order.amount) + BigInt(r.order.relayerFee);
      assert.ok(cost < left, `release ${i + 1} of 3 at ${xmr} piconero: ${cost} against ${left}`);
      left -= cost;
    }
  }
});

test("(c) mainnet-sized routes: split reserve and sweep fees stay under 1%", () => {
  // 0.05 XMR is about a $20 canary route; 0.5 XMR a typical route.
  for (const xmr of [50_000_000_000n, 500_000_000_000n]) {
    for (const w2 of [1, 2, 3, 4]) {
      const overhead = SPLIT_RESERVE + BigInt(w2) * SWEEP_FEE;
      assert.ok(overhead * 100n < xmr, `${overhead} of ${xmr}`);
      // What is left after reserve and fees is the rounding worst case only.
      assert.ok(xmrAtLegB(xmr, 100, w2) * 1000n >= ((xmr * 909n) / 1000n) * 990n);
    }
  }
});

test("payout count: daily and weekly x 2 sign 2 releases and a final sweep at the last expiry + 1", () => {
  for (const every of ["day", "week"] as const) {
    const step = every === "day" ? 86_400 : 7 * 86_400;
    const d = dest("p", 100, "send", { kind: "recurring", startsAt: NOW + 1200, every, count: 2 });
    const orders = ordersFor(d, STAGE_L_XMR * 4n, 2);
    const releases = orders.filter((o) => o.order.kind === KIND.SEND);
    assert.equal(releases.length, 2);
    assert.deepEqual(releases.map((o) => Number(o.order.notBefore)), [NOW + 1200, NOW + 1200 + step]);
    const sweep = orders.at(-1)!.order;
    assert.equal(sweep.kind, KIND.SWEEP);
    const last = releases.reduce((m, o) => Math.max(m, Number(o.order.expiry)), 0);
    assert.equal(Number(sweep.notBefore), last + 1);
  }
});

test("payout count is clamped: daily 2 to 30, weekly 2 to 4, none means the most", () => {
  assert.equal(payoutCount("day", 1), 2);
  assert.equal(payoutCount("day", 31), 30);
  assert.equal(payoutCount("day", null), 30);
  assert.equal(payoutCount("day", 7), 7);
  assert.equal(payoutCount("week", 9), 4);
  assert.equal(payoutCount("week", 0), 2);
  assert.equal(payoutCount("week", undefined), 4);
  const d = dest("p", 100, "send", { kind: "recurring", startsAt: null, every: "week", count: 12 });
  assert.equal(ordersFor(d, STAGE_L_XMR * 4n, 2).filter((o) => o.order.kind === KIND.SEND).length, 4);
});

// ---------- regression tests ----------
import { fallbackFor, MAX_RELAYER_FEE_WEI } from "./planner.ts";
import { computeScore, PLANNER_DEFAULTS } from "../score.ts";
import { checkAccepted } from "./relayer.ts";

test("H5 an empty fallback is the chain's first escrow destination, never the source", () => {
  const source = "0x9999999999999999999999999999999999999999";
  const ds = [{ ...dest("a", 60, "send", { kind: "recurring", startsAt: null, every: "day", count: 3 } as Destination["schedule"]), address: "0x5555555555555555555555555555555555555555" as `0x${string}` }, dest("b", 40, "stock")];
  assert.equal(fallbackFor("", ds), "0x5555555555555555555555555555555555555555");
  assert.notEqual(fallbackFor("", ds).toLowerCase(), source);
  assert.equal(fallbackFor("0x7777777777777777777777777777777777777777", ds), "0x7777777777777777777777777777777777777777");
  assert.throws(() => fallbackFor("", []));
});

test("H5 the score adds 30 when the fallback equals the source, and leaves pages without a fallback unchanged", () => {
  const base = computeScore({ ...PLANNER_DEFAULTS, scheduled: true, fallbackSameAsSource: false });
  const same = computeScore({ ...PLANNER_DEFAULTS, scheduled: true, fallbackSameAsSource: true });
  assert.equal(same.score - base.score, 30);
  assert.equal(same.factors.find((f) => f.id === "fallback")!.points, 30);
  assert.equal(same.suggestion?.label, "Use a fresh address");
  assert.equal(computeScore(PLANNER_DEFAULTS).factors.some((f) => f.id === "fallback"), false);
});

test("L4 the relayer fee is capped at 0.001 ETH an order and 1% of each release", () => {
  const d = dest("a", 100, "send", { kind: "recurring", startsAt: null, every: "day", count: 2 } as Destination["schedule"]);
  const plan = (fee: bigint, wei: bigint) =>
    planOrders({ salt: ("0x" + "ef".repeat(32)) as `0x${string}`, firstIndex: 0, dests: [d], expectedWei: new Map([["a", wei]]), tokens: { relayerFeeWei: fee, stockAddress: () => null }, fallback: "0x3333333333333333333333333333333333333333", signedAt: 1_800_000_000 });
  assert.throws(() => plan(MAX_RELAYER_FEE_WEI + 1n, 10n ** 20n), /above 0.001 ETH/);
  assert.throws(() => plan(10n ** 13n, 10n ** 15n), /more than 1%/);
  assert.doesNotThrow(() => plan(10n ** 13n, 10n ** 17n));
});

test("L2 a rescue never takes an index already signed on the route", () => {
  assert.equal(rescueIndex(new Set(), [255]), 254);
  assert.equal(rescueIndex(new Set([254]), [255, 253]), 252);
});

test("L1 every signed index must be in the relayer's accepted set", () => {
  assert.doesNotThrow(() => checkAccepted([0, 1, 2], { accepted: [0, 1, 2].map((index) => ({ index, executeAfter: "0" })) }));
  assert.throws(() => checkAccepted([0, 1, 2], { accepted: [] }), /order 0/);
  assert.throws(() => checkAccepted([0, 1, 2], { accepted: [{ index: 0, executeAfter: "0" }, { index: 2, executeAfter: "0" }] }), /order 1/);
});

test("a stock buy above 0.5 ETH per order is refused, with how many releases would carry it", () => {
  const plan = (wei: bigint, count: number) =>
    planOrders({
      salt: ("0x" + "ef".repeat(32)) as `0x${string}`,
      firstIndex: 0,
      dests: [dest("s", 100, "stock", count > 1 ? { kind: "recurring", startsAt: null, every: "week", count } : { kind: "now", startsAt: null, every: null, count: null })],
      expectedWei: new Map([["s", wei]]),
      tokens: { relayerFeeWei: 10n ** 13n, stockAddress: () => "0x2222222222222222222222222222222222222222" },
      fallback: "0x3333333333333333333333333333333333333333",
      signedAt: 1_800_000_000,
    });
  assert.throws(() => plan(2n * 10n ** 18n, 1), /up to 0\.5 Ethereum.*4 or more releases/);
  const ok = plan(2n * 10n ** 18n, 4);
  for (const o of ok.filter((x) => x.order.kind === KIND.SWAP_STOCK)) assert.ok(BigInt(o.order.amount) <= MAX_STOCK_ORDER_WEI);
  assert.doesNotThrow(() => plan(5n * 10n ** 17n, 1));
});

test("a stock buy carries the stock fee, sends and the final sweep keep the order fee", () => {
  const send = dest("p", 50, "send", { kind: "once", startsAt: null } as Destination["schedule"]);
  const buy = dest("s", 50, "stock");
  const stockFee = 18_000_000_000_000n;
  const orders = planOrders({
    salt: ("0x" + "ab".repeat(32)) as `0x${string}`, firstIndex: 0, dests: [send, buy],
    expectedWei: new Map([["p", 10n ** 16n], ["s", 10n ** 16n]]),
    tokens: { relayerFeeWei: 4_900_000_000_000n, stockFeeWei: stockFee, stockAddress: () => "0x2222222222222222222222222222222222222222" },
    fallback: "0x3333333333333333333333333333333333333333", signedAt: NOW,
  });
  const byKind = (k: number) => orders.filter((o) => o.order.kind === k).map((o) => BigInt(o.order.relayerFee));
  assert.deepEqual(byKind(KIND.SWAP_STOCK), [stockFee]);
  assert.deepEqual(byKind(KIND.SEND), [4_900_000_000_000n]);
  assert.deepEqual(byKind(KIND.SWEEP), [4_900_000_000_000n]);
  // the release is the cover minus its own fee: the stock buy gives up the larger fee, the send keeps more
  const amt = (k: number) => BigInt(orders.find((o) => o.order.kind === k)!.order.amount);
  assert.ok(amt(KIND.SWAP_STOCK) < amt(KIND.SEND));
});

test("the 1% cap is checked against the stock fee for a stock buy", () => {
  const buy = dest("s", 100, "stock");
  const plan = (wei: bigint) => planOrders({
    salt: ("0x" + "ac".repeat(32)) as `0x${string}`, firstIndex: 0, dests: [buy], expectedWei: new Map([["s", wei]]),
    tokens: { relayerFeeWei: 4_900_000_000_000n, stockFeeWei: 18_000_000_000_000n, stockAddress: () => "0x2222222222222222222222222222222222222222" },
    fallback: "0x3333333333333333333333333333333333333333", signedAt: NOW,
  });
  // 0.0015 ETH clears 1% of the 4.9e12 order fee but not of the 1.8e13 stock fee
  assert.throws(() => plan(1_500_000_000_000_000n), /more than 1%/);
  assert.doesNotThrow(() => plan(3_000_000_000_000_000n));
});

import { roundUpSig, w2Floor } from "./planner.ts";

test("mainnet route 2: every W2 keeps above its exchange minimum, and only the rest is split at random", () => {
  // W1 received 0.02697812 XMR; ChangeNOW's minimum for Monero to ETH on 4663 was 0.0117167 XMR (2026-12-16 03:45).
  const min = 11_716_700_000n;
  const floor = w2Floor(min);
  assert.equal(floor, 13_000_000_000n); // 0.0117167 x 1.1 + sweep fee 0.00004, rounded up to 0.013
  const d: Destination = { id: "d1", kind: "send", chainId: 4663, asset: "ETH", address: "0x7F05cfE3f9fab1BF1bEDFc76F5eE9e7091CEC3Ad", share: 100, schedule: { kind: "now", startsAt: null, every: null, count: null } };
  const a = assignW2({ split: 2, destinations: [d] } as never);
  for (let seed = 1; seed < 400; seed++) {
    const rand = lcg(seed);
    const out = splitAmounts(26_978_120_000n, a, [d], SPLIT_RESERVE, rand, new Map([["d1", floor]]));
    for (const v of out.values()) assert.ok(v >= floor, `seed ${seed}: ${v}`);
  }
  // Without the floor, some random splits fell under the minimum (the mainnet route 2 failure).
  let under = 0;
  for (let seed = 1; seed < 400; seed++) for (const v of splitAmounts(26_978_120_000n, a, [d], SPLIT_RESERVE, lcg(seed)).values()) if (v < min) under++;
  assert.ok(under > 0);
});

test("a part too small for every W2's floor is split evenly, and rounding up keeps 2 significant digits", () => {
  const d: Destination = { id: "d1", kind: "send", chainId: 4663, asset: "ETH", address: "0x7F05cfE3f9fab1BF1bEDFc76F5eE9e7091CEC3Ad", share: 100, schedule: { kind: "now", startsAt: null, every: null, count: null } };
  const a = assignW2({ split: 2, destinations: [d] } as never);
  const out = splitAmounts(20_200_000_000n, a, [d], SPLIT_RESERVE, lcg(3), new Map([["d1", 13_000_000_000n]]));
  assert.deepEqual([...out.values()], [10_000_000_000n, 10_000_000_000n]);
  assert.equal(roundUpSig(11_716_700_000n), 12_000_000_000n);
  assert.equal(roundUpSig(12_000_000_000n), 12_000_000_000n);
  assert.equal(roundUpSig(99_100n), 100_000n);
  assert.equal(w2Floor(0n), 0n);
});

import { maxSplit, MIN_ROUTE_WEI, splitOpensAt } from "./planner.ts";

test("owner 2026-12-16: routes start at 0.01 ETH, and each extra W2 opens once its fee is within 1 %", () => {
  const eth = (x: string) => BigInt(Math.round(Number(x) * 1e6)) * 10n ** 12n;
  assert.equal(MIN_ROUTE_WEI, eth("0.01"));
  assert.equal(maxSplit(MIN_ROUTE_WEI), 1);
  assert.equal(maxSplit(eth("0.1")), 1);
  assert.equal(maxSplit(eth("0.149999")), 1);
  assert.equal(maxSplit(eth("0.15")), 2);
  assert.equal(maxSplit(eth("0.3")), 3);
  assert.equal(maxSplit(eth("0.45")), 4);
  assert.equal(maxSplit(eth("100")), 4);
  for (const n of [2, 3, 4]) assert.equal(maxSplit(splitOpensAt(n)), n);
  assert.equal(splitOpensAt(1), 0n);
});
