import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.ts";
import { createHandler, type ErrorEvent } from "../src/handler.ts";
import { evm, mockEnv, startMock, xmrAddress, type MockState } from "./mock-upstream.ts";

let url = "";
let state: MockState;
let close: () => Promise<void>;
before(async () => ({ url, state, close } = await startMock()));
after(() => close());

const SITE = "http://localhost:3255";
let n = 0; // one client address per call unless a test names one, so the create limit only bites where tested
function host(role: "a" | "b", extra: Record<string, string> = {}) {
  const events: ErrorEvent[] = [];
  const { cfg, prices } = loadConfig(mockEnv(url, { PROXY_ROLE: role, ...extra }), (i, init) => fetch(i, init));
  const h = createHandler(cfg, prices, (e) => events.push(e));
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, client = `10.0.${(n = n + 1) >> 8}.${n & 255}`) => {
    const r = await h(new Request(`http://proxy${path}`, { method, headers: { origin: SITE, ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), client);
    return { status: r.status, headers: r.headers, body: r.status === 204 ? null : await r.json() };
  };
  return { call, events, cfg };
}
const order = (o: Record<string, unknown> = {}) => ({ provider: "changenow", from: "eth@4663", to: "xmr", amount: "1000000000000000", payout: xmrAddress(), refund: evm(), markupBps: 50, ...o });

test("host A: health, quote and create; CORS only for the listed site; no cookie", async () => {
  const a = host("a");
  const h = await a.call("GET", "/health");
  assert.deepEqual(h.body, { ok: true, host: "a", providers: ["changenow", "exolix", "oneclick"] });
  const q = await a.call("GET", "/quote?provider=changenow&from=eth@4663&to=xmr&amount=1000000000000000");
  assert.equal(q.status, 200);
  assert.equal(q.headers.get("access-control-allow-origin"), SITE);
  assert.equal(q.headers.get("set-cookie"), null);
  assert.equal(q.headers.get("cache-control"), "no-store");
  const other = await a.call("GET", "/health", undefined, { origin: "https://elsewhere.example" });
  assert.equal(other.headers.get("access-control-allow-origin"), null);
  const pre = await a.call("OPTIONS", "/orders");
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-methods"), "GET, POST");
  const c = await a.call("POST", "/orders", order());
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.match(c.body.orderId, /^cn-/);
});

test("host B answers status only, and reads what host A opened", async () => {
  const a = host("a");
  const b = host("b");
  const c = await a.call("POST", "/orders", order());
  const s = await b.call("GET", `/orders/${encodeURIComponent(c.body.orderId)}`);
  assert.equal(s.status, 200);
  assert.deepEqual(s.body, c.body);
  assert.equal((await b.call("GET", "/quote?provider=changenow&from=eth@4663&to=xmr&amount=1000000000000000")).status, 404);
  assert.equal((await b.call("POST", "/orders", order())).status, 404);
  assert.equal((await b.call("OPTIONS", "/orders")).headers.get("access-control-allow-methods"), "GET");
  assert.equal((await b.call("GET", "/orders/cn-abcdef0123456789")).body.code, "unknown_order");
  assert.equal((await b.call("GET", "/orders/zz-abcdef")).body.code, "unknown_order");
  assert.equal((await b.call("GET", "/orders/cn-..%2F..%2Fetc")).body.code, "unknown_order");
});

test("create rules: addresses, markup per leg , pairs, amounts, body size", async () => {
  const a = host("a");
  const code = async (o: Record<string, unknown>) => (await a.call("POST", "/orders", order(o))).body.code;
  assert.equal(await code({ payout: evm() }), "bad_payout", "ETH to Monero pays a Monero address");
  assert.equal(await code({ refund: xmrAddress() }), "bad_refund");
  assert.equal(await code({ markupBps: 0 }), "bad_markup", "leg A states its markup");
  assert.equal(await code({ from: "xmr", to: "eth@8453", payout: evm(), refund: xmrAddress(), markupBps: 50 }), "bad_markup", "leg B states none");
  assert.equal(await code({ provider: "exolix", from: "eth@42161" }), "markup_unavailable", "key-free Exolix takes no fee, so no leg A");
  assert.equal(await code({ provider: "exolix" }), "bad_pair", "Exolix has no Robinhood Chain");
  assert.equal(await code({ provider: "oneclick" }), "bad_pair");
  assert.equal(await code({ provider: "nope" }), "unknown_provider");
  assert.equal(await code({ from: "eth@1" }), "bad_asset");
  assert.equal(await code({ amount: "0" }), "bad_amount");
  assert.equal(await code({ amount: 1000 }), "bad_amount");
  assert.equal(await code({ amount: "12345678912345678" }), "too_precise");
  assert.equal((await a.call("POST", "/orders", "{not json")).body.code, "malformed");
  assert.equal((await a.call("POST", "/orders", JSON.stringify({ ...order(), pad: "x".repeat(17_000) }))).body.code, "too_large");
  const hop = await a.call("POST", "/orders", order({ provider: "oneclick", to: "eth@42161", payout: evm(), markupBps: 0 }), {}, "198.51.100.2");
  assert.equal(hop.status, 200, JSON.stringify(hop.body));
  const exb = await a.call("POST", "/orders", order({ provider: "exolix", from: "xmr", to: "eth@42161", amount: "500000000000", payout: evm(), refund: xmrAddress(), markupBps: 0 }), {}, "198.51.100.3");
  assert.equal(exb.status, 200, JSON.stringify(exb.body));
  const exq = await a.call("GET", "/quote?provider=exolix&from=eth@42161&to=xmr&amount=100000000000000000");
  assert.equal(exq.body.code, "markup_unavailable", "the planner skips key-free Exolix for leg A at the quote already");
});

test("an order above $100,000 is refused, and create stops while no price is known (fail closed)", async () => {
  const a = host("a");
  // 68 ETH at $1,480 is $100,640
  assert.equal((await a.call("POST", "/orders", order({ amount: (68n * 10n ** 18n).toString() }), {}, "198.51.100.4")).body.code, "route_too_large");
  assert.equal((await a.call("POST", "/orders", order({ amount: (67n * 10n ** 18n).toString() }), {}, "198.51.100.4")).status, 200);
  // 292 XMR at $343 is $100,156
  assert.equal((await a.call("POST", "/orders", order({ from: "xmr", to: "eth@8453", amount: (292n * 10n ** 12n).toString(), payout: evm(), refund: xmrAddress(), markupBps: 0 }), {}, "198.51.100.4")).body.code, "route_too_large");
  const fresh = host("a");
  state.pricesDown = true;
  try {
    const r = await fresh.call("POST", "/orders", order(), {}, "198.51.100.5");
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "price_unavailable");
    assert.equal((await fresh.call("GET", "/quote?provider=changenow&from=eth@4663&to=xmr&amount=1000000000000000")).status, 200, "quotes go on");
  } finally {
    state.pricesDown = false;
  }
});

test("rate limit: a burst of creates from one client stops at 6, another client is not affected", async () => {
  const a = host("a");
  const codes: number[] = [];
  for (let i = 0; i < 8; i++) codes.push((await a.call("POST", "/orders", order({ markupBps: 0 }), {}, "203.0.113.9")).status);
  assert.deepEqual(codes, [400, 400, 400, 400, 400, 400, 429, 429]);
  assert.equal((await a.call("POST", "/orders", order({ markupBps: 0 }), {}, "203.0.113.10")).status, 400);
});

test("upstream failures reach onError with code, operation and provider only", async () => {
  const a = host("a");
  state.failNext.add("/v2/exchange/estimated-amount");
  const r = await a.call("GET", "/quote?provider=changenow&from=eth@4663&to=xmr&amount=1000000000000000");
  assert.equal(r.status, 502);
  assert.equal(r.body.code, "provider_unavailable");
  assert.deepEqual(a.events, [{ code: "provider_unavailable", op: "quote", provider: "changenow" }]);
});
