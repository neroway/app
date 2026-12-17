/**
 * One local server that plays ChangeNOW (v2), Exolix (v2), 1Click (v0), Kraken and Bitfinex with the shapes read live
 * on 2026-12-14 (`test/fixtures/`). It keeps orders in memory, so a create on host A can be read back on host B.
 * Controls for tests: `failNext` (a 500 on the next call to a path), `lieNextCreate` (the create answer names a
 * deposit address other than the one the order really has), `setStatus`.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";

export const CN_KEY = "test-changenow-key";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const evm = () => `0x${randomBytes(20).toString("hex")}`;
export const xmrAddress = () => `4${Array.from(randomBytes(94), (b) => B58[b % 58]).join("")}`;
const id = (n: number) => randomBytes(n).toString("hex").slice(0, n);

const NET_CN: Record<string, string> = { hood: "ethhood", arbitrum: "etharb", base: "ethbase", xmr: "xmr" };
const XMR_PER_ETH = 4.3;

export interface MockState {
  cn: Map<string, any>;
  ex: Map<string, any>;
  oc: Map<string, any>;
  failNext: Set<string>;
  lieNextCreate: boolean;
  pricesDown: boolean;
  ethUsd: number;
  xmrUsd: number;
  calls: { method: string; path: string; headers: Record<string, string | string[] | undefined> }[];
}

async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const t = Buffer.concat(chunks).toString("utf8");
  return t ? JSON.parse(t) : {};
}

function send(res: ServerResponse, status: number, b: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(b));
}

export async function startMock(): Promise<{ url: string; state: MockState; close: () => Promise<void> }> {
  const state: MockState = { cn: new Map(), ex: new Map(), oc: new Map(), failNext: new Set(), lieNextCreate: false, pricesDown: false, ethUsd: 1480, xmrUsd: 343, calls: [] };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const p = url.pathname;
    const q = url.searchParams;
    state.calls.push({ method: req.method ?? "", path: p, headers: req.headers });
    if (state.failNext.has(p)) {
      state.failNext.delete(p);
      return send(res, 500, { message: "upstream exploded" });
    }

    // prices
    if (p === "/0/public/Ticker") {
      if (state.pricesDown) return send(res, 503, {});
      const t = (v: number) => ({ a: [String(v + 0.5)], b: [String(v - 0.5)] });
      return send(res, 200, { error: [], result: { XETHZUSD: t(state.ethUsd), XXMRZUSD: t(state.xmrUsd) } });
    }
    if (p === "/v2/tickers") {
      if (state.pricesDown) return send(res, 503, {});
      return send(res, 200, [["tETHUSD", state.ethUsd - 1, 1, state.ethUsd + 1, 1], ["tXMRUSD", state.xmrUsd - 1, 1, state.xmrUsd + 1, 1]]);
    }

    // ChangeNOW v2
    if (p.startsWith("/v2/exchange")) {
      if (req.headers["x-changenow-api-key"] !== CN_KEY) return send(res, 401, { error: "unauthorized", message: "Api Key required" });
      if (p === "/v2/exchange/range")
        return send(res, 200, { fromCurrency: q.get("fromCurrency"), fromNetwork: q.get("fromNetwork"), toCurrency: q.get("toCurrency"), toNetwork: q.get("toNetwork"), flow: "standard", maxAmount: null, minAmount: q.get("fromCurrency") === "xmr" ? 0.0117743 : 0.0027 });
      if (p === "/v2/exchange/estimated-amount") {
        const a = Number(q.get("fromAmount"));
        const out = q.get("fromCurrency") === "eth" ? a * XMR_PER_ETH * 0.98 : (a / XMR_PER_ETH) * 0.98;
        return send(res, 200, { fromCurrency: q.get("fromCurrency"), fromNetwork: q.get("fromNetwork"), toCurrency: q.get("toCurrency"), toNetwork: q.get("toNetwork"), flow: "standard", type: "direct", rateId: null, validUntil: null, transactionSpeedForecast: "1-15", warningMessage: null, depositFee: 0.00006, withdrawalFee: 0.009, userId: null, fromAmount: a, toAmount: Number(out.toFixed(7)) });
      }
      if (p === "/v2/exchange" && req.method === "POST") {
        const b = await body(req);
        const o = {
          id: id(14), status: "waiting", fromCurrency: b.fromCurrency, fromNetwork: b.fromNetwork, toCurrency: b.toCurrency, toNetwork: b.toNetwork,
          expectedAmountFrom: Number(b.fromAmount), expectedAmountTo: null, amountFrom: null, amountTo: null,
          payinAddress: b.fromCurrency === "xmr" ? xmrAddress() : evm(), payoutAddress: b.address, refundAddress: b.refundAddress || null,
          payinExtraId: null, payinHash: null, payoutHash: null, fromLegacyTicker: NET_CN[b.fromNetwork], toLegacyTicker: NET_CN[b.toNetwork],
        };
        state.cn.set(o.id, o);
        const lie = state.lieNextCreate;
        state.lieNextCreate = false;
        return send(res, 200, {
          id: o.id, fromAmount: o.expectedAmountFrom, toAmount: 0.1, flow: "standard", type: "direct",
          payinAddress: lie ? (b.fromCurrency === "xmr" ? xmrAddress() : evm()) : o.payinAddress, payoutAddress: o.payoutAddress, payinExtraId: "", payoutExtraId: "",
          fromCurrency: o.fromCurrency, toCurrency: o.toCurrency, refundAddress: o.refundAddress ?? "", refundExtraId: "", validUntil: null, rateId: null,
          fromNetwork: o.fromNetwork, toNetwork: o.toNetwork,
        });
      }
      if (p === "/v2/exchange/by-id") {
        const o = state.cn.get(q.get("id") ?? "");
        if (!o) return send(res, 400, { error: "not_valid_params", message: "Not valid ID" });
        return send(res, 200, { ...o, actionsAvailable: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      }
    }

    // Exolix v2
    if (p === "/api/v2/rate") {
      const a = Number(q.get("amount"));
      const ethIn = q.get("coinFrom") === "ETH";
      const min = ethIn ? 0.03352421 : 0.1432581;
      if (a < min) return send(res, 200, { fromAmount: a, toAmount: 0, message: "Amount to exchange is below the possible min amount to exchange", minAmount: min, maxAmount: 193.43633626 });
      const out = ethIn ? a * XMR_PER_ETH * 0.995 : (a / XMR_PER_ETH) * 0.995;
      return send(res, 200, { fromAmount: a, toAmount: Number(out.toFixed(8)), rate: 0.23, message: null, minAmount: min, withdrawMin: 6.058182e-7, maxAmount: 825.41847695, priceImpact: "0" });
    }
    if (p === "/api/v2/transactions" && req.method === "POST") {
      const b = await body(req);
      if (!b.coinFrom || !b.withdrawalAddress) return send(res, 400, { status: 400, errors: { coinFrom: "coinFrom must be alphanumeric value with symbols." } });
      const coin = (c: string, n: string) => ({ coinCode: c, coinName: c, network: n, networkName: n, networkShortName: n, icon: "", memoName: "" });
      const tx = {
        id: `ex${id(12)}`, amount: Number(b.amount), amountTo: 0.1, coinFrom: coin(b.coinFrom, b.networkFrom), coinTo: coin(b.coinTo, b.networkTo), comment: null,
        createdAt: new Date().toISOString(), depositAddress: b.coinFrom === "XMR" ? xmrAddress() : evm(), depositExtraId: null,
        withdrawalAddress: b.withdrawalAddress, withdrawalExtraId: null, refundAddress: b.refundAddress ?? null, refundExtraId: null,
        hashIn: { hash: null, link: null }, hashOut: { hash: null, link: null }, rate: 4.3, rateType: "float", affiliateToken: null, status: "wait", email: null,
      };
      state.ex.set(tx.id, tx);
      return send(res, 200, tx);
    }
    const ex = /^\/api\/v2\/transactions\/([\w]+)$/.exec(p);
    if (ex) {
      const tx = state.ex.get(ex[1]);
      return tx ? send(res, 200, tx) : send(res, 404, { error: "Not found" });
    }

    // 1Click v0
    if (p === "/v0/quote" && req.method === "POST") {
      const b = await body(req);
      const out = ((BigInt(b.amount) * 9968n) / 10_000n).toString();
      const quote: any = { amountIn: b.amount, amountInFormatted: "x", amountInUsd: "1", minAmountIn: b.amount, amountOut: out, amountOutFormatted: "x", amountOutUsd: "1", minAmountOut: out, timeEstimate: 30 };
      if (!b.dry) Object.assign(quote, { depositAddress: evm(), deadline: b.deadline, timeWhenInactive: b.deadline });
      const r = { correlationId: id(8), timestamp: new Date().toISOString(), signature: "ed25519:x", quoteRequest: b, quote };
      if (!b.dry) state.oc.set(quote.depositAddress.toLowerCase(), { r, status: "PENDING_DEPOSIT" });
      return send(res, 201, r);
    }
    if (p === "/v0/status") {
      const s = state.oc.get((q.get("depositAddress") ?? "").toLowerCase());
      if (!s) return send(res, 404, { message: `Deposit address ${q.get("depositAddress")} not found`, error: "Not Found", statusCode: 404 });
      return send(res, 200, { correlationId: id(8), quoteResponse: s.r, status: s.status, updatedAt: new Date().toISOString(), swapDetails: { intentHashes: [], nearTxHashes: [], originChainTxHashes: [], destinationChainTxHashes: [], ...(s.details ?? {}) } });
    }
    send(res, 404, { message: "no such mock path" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, state, close: () => new Promise((r) => server.close(() => r())) };
}

/** Environment that points every adapter and price source at the mock. */
export const mockEnv = (url: string, extra: Record<string, string> = {}): Record<string, string> => ({
  CHANGENOW_API_KEY: CN_KEY,
  CHANGENOW_BASE: url,
  CHANGENOW_MARKUP_BPS: "50",
  EXOLIX_BASE: url,
  ONECLICK_BASE: url,
  PRICE_KRAKEN_BASE: url,
  PRICE_BITFINEX_BASE: url,
  UPSTREAM_TIMEOUT_MS: "3000",
  ...extra,
});
