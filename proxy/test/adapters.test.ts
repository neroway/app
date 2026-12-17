import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNow } from "../src/adapters/changenow.ts";
import { Exolix } from "../src/adapters/exolix.ts";
import { OneClick } from "../src/adapters/oneclick.ts";
import { ProxyError, parseAsset } from "../src/types.ts";
import { CN_KEY, evm, startMock, xmrAddress, type MockState } from "./mock-upstream.ts";

let url = "";
let state: MockState;
let close: () => Promise<void>;
before(async () => ({ url, state, close } = await startMock()));
after(() => close());

const up = () => ({ fetch: (i: string, init?: RequestInit) => fetch(i, init), timeoutMs: 3000 });
const ETH_HOOD = parseAsset("eth@4663");
const ETH_ARB = parseAsset("eth@42161");
const ETH_BASE = parseAsset("eth@8453");
const XMR = parseAsset("xmr");
const milli = 10n ** 15n;

test("ChangeNOW: quote, create and status map to the wire shape, on both directions", async () => {
  const cn = new ChangeNow(up(), CN_KEY, 50, url);
  const q = await cn.quote(ETH_HOOD, XMR, 10n * milli);
  assert.equal(q.max, "0", "no maximum from ChangeNOW reads as 0");
  assert.equal(q.min, (27n * 10n ** 14n).toString());
  assert.ok(BigInt(q.amountOut) > 0n);

  const payout = xmrAddress();
  const refund = evm();
  const o = await cn.create(ETH_HOOD, XMR, { from: "eth@4663", to: "xmr", amount: 10n * milli, payout, refund, markupBps: 50 });
  assert.match(o.orderId, /^cn-[0-9a-f]{14}$/);
  assert.deepEqual([o.provider, o.from, o.to, o.depositAmount, o.payout, o.refund, o.status], ["changenow", "eth@4663", "xmr", (10n * milli).toString(), payout, refund, "waiting"]);

  const s = await cn.status(o.orderId.slice(3));
  assert.deepEqual({ ...s, status: s!.status }, o, "host B reads the same order host A opened");
  state.cn.get(o.orderId.slice(3)).status = "verifying";
  assert.equal((await cn.status(o.orderId.slice(3)))!.status, "hold");
  state.cn.get(o.orderId.slice(3)).status = "something new";
  assert.equal((await cn.status(o.orderId.slice(3)))!.status, "hold", "an unknown status holds, never finishes");

  const back = await cn.create(XMR, ETH_BASE, { from: "xmr", to: "eth@8453", amount: 123_456_789_012n, payout: evm(), refund: xmrAddress(), markupBps: 0 });
  assert.equal(back.depositAmount, "123456789012");
  assert.equal((await cn.status(back.orderId.slice(3)))!.depositAmount, "123456789012");
});

test("ChangeNOW: an unknown id is null, a bad key is refused, a 500 is unavailable, a long amount is refused before any call", async () => {
  const cn = new ChangeNow(up(), CN_KEY, 50, url);
  assert.equal(await cn.status("abcdef0123456789"), null);
  assert.equal(await cn.status("../../etc"), null);
  await assert.rejects(new ChangeNow(up(), "wrong", 50, url).quote(ETH_ARB, XMR, milli), (e: ProxyError) => e.code === "provider_refused");
  await new Promise((r) => setTimeout(r, 100)); // the refused quote's second request lands first
  state.failNext.add("/v2/exchange/range");
  await assert.rejects(cn.quote(ETH_ARB, XMR, milli), (e: ProxyError) => e.code === "provider_unavailable");
  const calls = state.calls.length;
  await assert.rejects(cn.create(ETH_ARB, XMR, { from: "eth@42161", to: "xmr", amount: 12_345_678_912_345_678n, payout: xmrAddress(), refund: evm(), markupBps: 50 }), (e: ProxyError) => e.code === "too_precise");
  assert.equal(state.calls.length, calls, "no order is opened for an amount the provider cannot echo exactly");
});

test("ChangeNOW: a create answer with another deposit address is not caught on host A, but host B reads the real one", async () => {
  const cn = new ChangeNow(up(), CN_KEY, 50, url);
  state.lieNextCreate = true;
  const a = await cn.create(ETH_HOOD, XMR, { from: "eth@4663", to: "xmr", amount: milli, payout: xmrAddress(), refund: evm(), markupBps: 50 });
  const b = await cn.status(a.orderId.slice(3));
  assert.notEqual(a.depositAddress, b!.depositAddress, "this is the case APP-5 exists for; app5 test shows the browser stops on it");
});

test("Exolix: Arbitrum only, key-free has no markup, quotes below the minimum deliver 0, create and status agree", async () => {
  const ex = new Exolix(up(), null, 30, url);
  assert.equal(ex.markupBps, 0, "no affiliate key, no fee: not a leg A provider");
  assert.equal(new Exolix(up(), "k", 30, url).markupBps, 30);
  assert.equal(ex.serves(ETH_ARB, XMR), true);
  assert.equal(ex.serves(ETH_HOOD, XMR), false);
  assert.equal(ex.serves(ETH_BASE, XMR), false);
  const low = await ex.quote(ETH_ARB, XMR, milli);
  assert.equal(low.amountOut, "0");
  assert.equal(low.min, "33524210000000000");
  const q = await ex.quote(ETH_ARB, XMR, 100n * milli);
  assert.ok(BigInt(q.amountOut) > 0n);

  const payout = xmrAddress();
  const refund = evm();
  const o = await ex.create(ETH_ARB, XMR, { from: "eth@42161", to: "xmr", amount: 100n * milli, payout, refund, markupBps: 50 });
  assert.match(o.orderId, /^ex-ex[0-9a-f]{12}$/);
  assert.equal(o.status, "waiting");
  assert.deepEqual(await ex.status(o.orderId.slice(3)), o);
  const tx = state.ex.get(o.orderId.slice(3));
  Object.assign(tx, { status: "success", hashIn: { hash: "0xin" }, hashOut: { hash: "out" } });
  const done = (await ex.status(o.orderId.slice(3)))!;
  assert.deepEqual([done.status, done.payinHash, done.payoutHash, done.amountOut], ["finished", "0xin", "out", "100000000000"]);
  assert.equal(await ex.status("ex000000000000"), null);
});

test("1Click hop: integer amounts, deposit address is the order, status by address", async () => {
  const oc = new OneClick(up(), null, 10n ** 14n, url);
  assert.equal(oc.serves(ETH_HOOD, ETH_ARB), true);
  assert.equal(oc.serves(ETH_HOOD, ETH_HOOD), false);
  assert.equal(oc.serves(ETH_HOOD, XMR), false);
  const amount = 123_456_789_123_456_789n; // 18 digits: exact here, 1Click takes integer strings
  const q = await oc.quote(ETH_HOOD, ETH_ARB, amount);
  assert.equal(q.amountOut, ((amount * 9968n) / 10_000n).toString());
  const payout = evm();
  const refund = evm();
  const o = await oc.create(ETH_HOOD, ETH_ARB, { from: "eth@4663", to: "eth@42161", amount, payout, refund, markupBps: 0 });
  assert.equal(o.orderId, `oc-${o.depositAddress}`);
  assert.equal(o.depositAmount, amount.toString());
  assert.deepEqual(await oc.status(o.depositAddress), o);
  const s = state.oc.get(o.depositAddress.toLowerCase());
  s.status = "SUCCESS";
  s.details = { amountOut: "99", originChainTxHashes: [{ hash: "0xa", explorerUrl: "" }], destinationChainTxHashes: [{ hash: "0xb", explorerUrl: "" }] };
  const d = (await oc.status(o.depositAddress))!;
  assert.deepEqual([d.status, d.payinHash, d.payoutHash, d.amountOut], ["finished", "0xa", "0xb", "99"]);
  assert.equal(await oc.status(evm()), null);
  await assert.rejects(oc.create(ETH_HOOD, ETH_ARB, { from: "eth@4663", to: "eth@42161", amount: 10n ** 13n, payout, refund, markupBps: 0 }), (e: ProxyError) => e.code === "out_of_range");
});
