/**
 * ChangeNOW sets its partner fee per API key, so leg A (ETH to Monero) goes through the fee key and every other order
 * through the fee-free key when one is configured. An order is read back with whichever key
 * opened it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNow } from "../src/adapters/changenow.ts";
import type { Asset } from "../src/types.ts";

const ETH = { code: "eth@42161", kind: "eth", chainId: 42161 } as unknown as Asset;
const XMR = { code: "xmr", kind: "xmr" } as unknown as Asset;

function recorder(orderKey: string) {
  const seen: { url: string; key: string }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const key = new Headers(init?.headers).get("x-changenow-api-key") ?? "";
    seen.push({ url, key });
    if (url.includes("/by-id")) {
      if (key !== orderKey) return new Response(JSON.stringify({ error: "not_valid_params", message: "Not valid ID" }), { status: 400 });
      return new Response(JSON.stringify({ id: "abc123def", status: "waiting", fromCurrency: "xmr", fromNetwork: "xmr", toCurrency: "eth", toNetwork: "arbitrum", expectedAmountFrom: 0.5, amountFrom: null, amountTo: null, payinAddress: "4xx", payoutAddress: "0xab", refundAddress: "4yy", payinHash: null, payoutHash: null }), { status: 200 });
    }
    if (url.includes("estimated-amount")) return new Response(JSON.stringify({ toAmount: 1 }), { status: 200 });
    if (url.includes("/range")) return new Response(JSON.stringify({ minAmount: 0.001, maxAmount: null }), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  return { up: { fetch, timeoutMs: 1000 }, seen };
}

test("leg A quotes with the fee key, the other direction with the fee-free key", async () => {
  const r = recorder("");
  const cn = new ChangeNow(r.up, "FEE", 40, "https://cn.test", "NOFEE");
  await cn.quote(ETH, XMR, 10n ** 16n);
  assert.deepEqual([...new Set(r.seen.map((s) => s.key))], ["FEE"]);
  r.seen.length = 0;
  await cn.quote(XMR, ETH, 5n * 10n ** 11n);
  assert.deepEqual([...new Set(r.seen.map((s) => s.key))], ["NOFEE"]);
});

test("without a fee-free key, the fee key serves both directions", async () => {
  const r = recorder("");
  const cn = new ChangeNow(r.up, "FEE", 40, "https://cn.test");
  await cn.quote(XMR, ETH, 5n * 10n ** 11n);
  assert.deepEqual([...new Set(r.seen.map((s) => s.key))], ["FEE"]);
});

test("status finds an order opened with the fee-free key", async () => {
  const r = recorder("NOFEE");
  const cn = new ChangeNow(r.up, "FEE", 40, "https://cn.test", "NOFEE");
  const o = await cn.status("abc123def");
  assert.equal(o?.orderId, "cn-abc123def");
  assert.deepEqual(r.seen.map((s) => s.key), ["FEE", "NOFEE"]);
});

test("status of an unknown id is null after both keys", async () => {
  const r = recorder("OTHER");
  const cn = new ChangeNow(r.up, "FEE", 40, "https://cn.test", "NOFEE");
  assert.equal(await cn.status("abc123def"), null);
  assert.equal(r.seen.length, 2);
});
