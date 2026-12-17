// the APP-5 comparison covers every field that decides where money goes. One case per field, against the
// request and between the hosts, plus the two-host rule and the outage path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createOnA, differsBetweenHosts, differsFromRequest, differsInStatus, ExchangeMismatch, hosts, status, verifyAnswers, verifyOnB, type OrderRequest } from "./exchange.ts";
import type { ExchangeLeg } from "./types.ts";
import type { RuntimeConfig } from "../runtime.ts";

const REQ: OrderRequest = {
  provider: "changenow",
  from: "eth@46630",
  to: "xmr",
  amount: "100000000000000000",
  payout: "5BzeroW1addressxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  refund: "0x1111111111111111111111111111111111111111",
  markupBps: 50,
};

const LEG: ExchangeLeg = {
  orderId: "ord-1",
  provider: REQ.provider,
  depositAddress: "0x2222222222222222222222222222222222222222",
  depositAmount: REQ.amount,
  payout: REQ.payout,
  refund: REQ.refund,
  from: REQ.from,
  to: REQ.to,
  status: "waiting",
  payinHash: null,
  payoutHash: null,
  amountOut: null,
};

const with_ = (patch: Partial<ExchangeLeg>): ExchangeLeg => ({ ...LEG, ...patch });

// ---------- one host against the request ----------

const REQUEST_CASES: [string, Partial<ExchangeLeg>][] = [
  ["orderId", { orderId: "" }],
  ["from", { from: "eth@8453" }],
  ["to", { to: "eth@46630" }],
  ["payout", { payout: "5BzeroOTHERxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" }],
  ["refund", { refund: "0x3333333333333333333333333333333333333333" }],
  ["depositAmount", { depositAmount: "100000000000000001" }],
  ["depositAddress", { depositAddress: "" }],
  ["provider", { provider: "exolix" }],
];

for (const [field, patch] of REQUEST_CASES) {
  test(`H1 host A ${field} differing from the request stops the route`, () => {
    assert.deepEqual(differsFromRequest(REQ, with_(patch)), [field]);
    assert.throws(() => verifyAnswers(REQ, with_(patch), LEG), (e: unknown) => e instanceof ExchangeMismatch && e.fields.includes(`host A ${field}`));
  });
  test(`H1 host B ${field} differing from the request stops the route`, () => {
    assert.throws(() => verifyAnswers(REQ, LEG, with_(patch)), (e: unknown) => e instanceof ExchangeMismatch && e.fields.includes(`host B ${field}`));
  });
}

test("H1 the chain is part of the asset code: the same coin on another chain is a mismatch", () => {
  assert.deepEqual(differsFromRequest(REQ, with_({ from: "eth@42161" })), ["from"]);
  assert.deepEqual(differsFromRequest({ ...REQ, from: "xmr", to: "eth@4663" }, with_({ from: "xmr", to: "eth@8453" })), ["to"]);
});

test("H1 the requested amount is compared as a number, and garbage is a mismatch", () => {
  assert.deepEqual(differsFromRequest(REQ, with_({ depositAmount: "0100000000000000000" })), []);
  assert.deepEqual(differsFromRequest(REQ, with_({ depositAmount: "1e17" })), ["depositAmount"]);
  assert.deepEqual(differsFromRequest(REQ, with_({ depositAmount: undefined as unknown as string })), ["depositAmount"]);
});

test("H1 EVM addresses compare by value, Monero addresses exactly", () => {
  assert.deepEqual(differsFromRequest(REQ, with_({ refund: REQ.refund.toUpperCase().replace("0X", "0x") })), []);
  assert.deepEqual(differsFromRequest(REQ, with_({ payout: REQ.payout.toLowerCase() })), ["payout"]);
});

// ---------- host B against host A ----------

const HOST_CASES: [string, Partial<ExchangeLeg>][] = [
  ["orderId", { orderId: "ord-2" }],
  ["provider", { provider: "exolix" }],
  ["depositAddress", { depositAddress: "0x4444444444444444444444444444444444444444" }],
  ["from", { from: "eth@1" }],
  ["to", { to: "btc" }],
  ["payout", { payout: "5BzeroB" }],
  ["refund", { refund: "0x5555555555555555555555555555555555555555" }],
  ["depositAmount", { depositAmount: "1" }],
];

for (const [field, patch] of HOST_CASES) {
  test(`H1 hosts disagreeing on ${field} stops the route`, () => {
    assert.ok(differsBetweenHosts(LEG, with_(patch)).includes(field));
    assert.throws(() => verifyAnswers(REQ, LEG, with_(patch)), (e: unknown) => e instanceof ExchangeMismatch && e.fields.includes(`hosts ${field}`));
  });
}

test("H1 matching answers pass and take host B's status", () => {
  const out = verifyAnswers(REQ, LEG, with_({ status: "confirming", depositAddress: LEG.depositAddress.toUpperCase().replace("0X", "0x") }));
  assert.equal(out.status, "confirming");
  assert.equal(out.depositAddress, LEG.depositAddress);
});

// ---------- the two hosts ----------

const cfg = (a: string, b: string) => ({ exchange: { a, b } }) as unknown as RuntimeConfig;

test("H1 one host named twice is refused (L7)", () => {
  assert.throws(() => hosts(cfg("https://a.example/x", "https://A.example/x/")), /one exchange host twice/);
  assert.doesNotThrow(() => hosts(cfg("https://a.example", "https://b.example")));
});

function stubFetch(answers: Record<string, () => Response>) {
  const calls: string[] = [];
  const prev = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${String(url)}`;
    calls.push(key);
    const f = answers[key];
    if (!f) throw new TypeError("fetch failed");
    return f();
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = prev) };
}

test("H1 host A answering for another refund is refused before anything is stored", async () => {
  const s = stubFetch({ "POST https://a.example/orders": () => Response.json(with_({ refund: "0x6666666666666666666666666666666666666666" })) });
  try {
    await assert.rejects(createOnA(cfg("https://a.example", "https://b.example"), REQ), (e: unknown) => e instanceof ExchangeMismatch && e.fields.join() === "host A refund");
  } finally {
    s.restore();
  }
});

test("M4 host B down is a plain error (retry the read), host B disagreeing is a mismatch (stop)", async () => {
  const c = cfg("https://a.example", "https://b.example");
  let s = stubFetch({});
  try {
    await assert.rejects(verifyOnB(c, REQ, LEG), (e: unknown) => !(e instanceof ExchangeMismatch));
  } finally {
    s.restore();
  }
  s = stubFetch({ "GET https://b.example/orders/ord-1": () => Response.json(with_({ depositAddress: "0x7777777777777777777777777777777777777777" })) });
  try {
    await assert.rejects(verifyOnB(c, REQ, LEG), (e: unknown) => e instanceof ExchangeMismatch);
  } finally {
    s.restore();
  }
});

test("an answer without the provider the browser picked is a mismatch; an older record still reads", () => {
  assert.deepEqual(differsFromRequest(REQ, with_({ provider: undefined })), ["provider"]);
  const old = { ...LEG, provider: undefined };
  assert.deepEqual(differsBetweenHosts(old, { ...old }), [], "neither host names a provider for an order opened by an older build");
});

test("mainnet route 1: a status read after the deposit takes the amount the provider received", async () => {
  // Order for 0.045 XMR, swept 0.0449693 (the balance less the Monero fee); ChangeNOW then reports what it received.
  const leg = with_({ from: "xmr", to: "eth@4663", depositAddress: "89NQxmrDeposit", depositAmount: "45000000000", payout: "0x7F05cfE3f9fab1BF1bEDFc76F5eE9e7091CEC3Ad", refund: "47deW2a", status: "exchanging" });
  const received = { ...leg, depositAmount: "44969300000", status: "finished", payoutHash: "0x0f76", amountOut: "9545030000000000" };
  assert.deepEqual(differsInStatus(leg, received), []);
  const c = cfg("https://a.example", "https://b.example");
  let s = stubFetch({ "GET https://b.example/orders/ord-1": () => Response.json(received) });
  try {
    assert.equal((await status(c, leg)).status, "finished");
  } finally {
    s.restore();
  }
  // Everything that decides where money goes still stops the route.
  for (const patch of [{ depositAddress: "89NQother" }, { payout: "0x3333333333333333333333333333333333333333" }, { refund: "47deOther" }, { to: "eth@8453" }, { orderId: "ord-2" }]) {
    assert.ok(differsInStatus(leg, { ...received, ...patch }).length > 0, JSON.stringify(patch));
    s = stubFetch({ "GET https://b.example/orders/ord-1": () => Response.json({ ...received, ...patch }) });
    try {
      await assert.rejects(status(c, leg), (e: unknown) => e instanceof ExchangeMismatch);
    } finally {
      s.restore();
    }
  }
  // Before any deposit the amount is still part of APP-5.
  assert.ok(differsBetweenHosts(leg, received).includes("depositAmount"));
});
