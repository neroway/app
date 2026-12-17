/**
 * The proxy's HTTP surface, as a fetch-style handler so the same code runs on Node (host A) and as a Cloudflare
 * Worker (host B). The invariants it serves:
 *
 * - APP-3: nothing here writes a request body, an address, an amount, an order id or a client address anywhere. The
 *   only output is `onError`, called for upstream or internal failures with the error code, the operation and the
 *   provider name.
 * - APP-5: host A answers quote and create; host B answers status only. Order ids carry the provider prefix, so host B
 *   needs no stored state to read an order.
 * - Cap: an order worth more than `maxUsd` is refused at create, and create is refused while no price is known.
 * - Markup: an ETH to Monero order states the leg A markup and goes only to a provider whose account takes one.
 *
 * Wire shapes: GET /quote?provider&from&to&amount, POST /orders, GET /orders/:id,
 * GET /health; errors are `{error, code, detail?}`.
 */
import type { Config } from "./config.ts";
import type { PriceSource } from "./price.ts";
import { usdOf } from "./price.ts";
import { DEFAULT_LIMITS, RateLimiter } from "./ratelimit.ts";
import { ProxyError, checkAddress, parseAsset, type Adapter } from "./types.ts";

export interface ErrorEvent {
  code: string;
  op: "quote" | "create" | "status" | "other";
  provider: string | null;
}

export type Handler = (req: Request, client: string) => Promise<Response>;

const MAX_BODY = 16 * 1024;
const ORDER_ID = /^(cn|ex|oc)-([A-Za-z0-9]{6,40}|0x[0-9a-fA-F]{40})$/;

export function createHandler(cfg: Config, prices: PriceSource, onError: (e: ErrorEvent) => void = () => {}): Handler {
  const limiter = new RateLimiter(DEFAULT_LIMITS);
  const byId = new Map(cfg.adapters.map((a) => [a.id, a]));
  const byPrefix = new Map(cfg.adapters.map((a) => [a.prefix, a]));

  const headers = (req: Request): Record<string, string> => {
    const h: Record<string, string> = {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      vary: "Origin",
    };
    const origin = req.headers.get("origin");
    if (origin && cfg.origins.includes(origin)) {
      h["access-control-allow-origin"] = origin;
      h["access-control-allow-methods"] = cfg.role === "a" ? "GET, POST" : "GET";
      h["access-control-allow-headers"] = "content-type";
      h["access-control-max-age"] = "600";
    }
    return h;
  };
  const json = (req: Request, status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: headers(req) });

  const adapterFor = (provider: unknown): Adapter => {
    const a = typeof provider === "string" ? byId.get(provider) : undefined;
    if (!a) throw new ProxyError(400, "unknown_provider", "This exchange is not served here.");
    return a;
  };
  const amountOf = (v: unknown): bigint => {
    if (typeof v !== "string" || !/^\d{1,40}$/.test(v) || BigInt(v) === 0n) throw new ProxyError(400, "bad_amount", "The amount must be a whole number of the smallest unit, above zero.");
    return BigInt(v);
  };
  const pair = (a: Adapter, fromS: unknown, toS: unknown) => {
    const from = parseAsset(fromS);
    const to = parseAsset(toS);
    if (!a.serves(from, to)) throw new ProxyError(400, "bad_pair", "This exchange does not carry that pair.");
    if (from.kind === "eth" && to.kind === "xmr" && a.markupBps === 0)
      throw new ProxyError(400, "markup_unavailable", "This exchange cannot carry the first exchange of a route.");
    return { from, to };
  };

  async function route(req: Request, client: string): Promise<{ status: number; body: unknown; op: ErrorEvent["op"]; provider: string | null }> {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/health") return { status: 200, body: { ok: true, host: cfg.role, providers: cfg.adapters.map((a) => a.id) }, op: "other", provider: null };

    if (req.method === "GET" && url.pathname === "/quote" && cfg.role === "a") {
      if (!limiter.take("quote", client)) throw new ProxyError(429, "rate_limited", "Too many requests. Try again in a minute.");
      const q = url.searchParams;
      const a = adapterFor(q.get("provider"));
      const { from, to } = pair(a, q.get("from"), q.get("to"));
      return { status: 200, body: await a.quote(from, to, amountOf(q.get("amount"))), op: "quote", provider: a.id };
    }

    if (req.method === "POST" && url.pathname === "/orders" && cfg.role === "a") {
      if (!limiter.take("create", client)) throw new ProxyError(429, "rate_limited", "Too many requests. Try again in a minute.");
      const len = Number(req.headers.get("content-length") ?? "0");
      if (len > MAX_BODY) throw new ProxyError(413, "too_large", "The request is too large.");
      const text = await req.text();
      if (text.length > MAX_BODY) throw new ProxyError(413, "too_large", "The request is too large.");
      let b: Record<string, unknown>;
      try {
        b = JSON.parse(text);
        if (!b || typeof b !== "object") throw new Error();
      } catch {
        throw new ProxyError(400, "malformed", "The request is not valid JSON.");
      }
      const a = adapterFor(b.provider);
      const { from, to } = pair(a, b.from, b.to);
      const amount = amountOf(b.amount);
      const payout = checkAddress(to, b.payout, "payout");
      const refund = checkAddress(from, b.refund, "refund");
      const legA = from.kind === "eth" && to.kind === "xmr";
      const markupBps = b.markupBps ?? 0;
      if (markupBps !== (legA ? cfg.legAMarkupBps : 0)) throw new ProxyError(400, "bad_markup", "The markup does not match this kind of order.");
      const p = await prices.get();
      if (!p) throw new ProxyError(503, "price_unavailable", "Prices did not load. Try again in a minute.");
      if (usdOf(from.kind, amount, p) > cfg.maxUsd) throw new ProxyError(400, "route_too_large", "One route carries up to $100,000. Lower the amount or split it into two routes.");
      return { status: 200, body: await a.create(from, to, { from: from.code, to: to.code, amount, payout, refund, markupBps }), op: "create", provider: a.id };
    }

    const m = req.method === "GET" ? /^\/orders\/([^/]+)$/.exec(url.pathname) : null;
    if (m) {
      if (!limiter.take("status", client)) throw new ProxyError(429, "rate_limited", "Too many requests. Try again in a minute.");
      const id = decodeURIComponent(m[1]);
      const parts = ORDER_ID.exec(id);
      const a = parts ? byPrefix.get(parts[1]) : undefined;
      const o = a ? await a.status(parts![2]) : null;
      if (!o) throw new ProxyError(404, "unknown_order", "No such order.");
      return { status: 200, body: o, op: "status", provider: a!.id };
    }
    throw new ProxyError(404, "not_found", "No such endpoint.");
  }

  return async (req: Request, client: string) => {
    if (req.method === "OPTIONS") return json(req, 204, null);
    let op: ErrorEvent["op"] = "other";
    const path = new URL(req.url).pathname;
    if (path === "/quote") op = "quote";
    else if (path === "/orders") op = "create";
    else if (path.startsWith("/orders/")) op = "status";
    try {
      const r = await route(req, client);
      return json(req, r.status, r.body);
    } catch (e) {
      const err = e instanceof ProxyError ? e : new ProxyError(500, "internal", "The exchange service had a problem. Try again in a minute.");
      if (err.status >= 500) onError({ code: err.code, op, provider: providerOf(req) });
      return json(req, err.status, { error: err.message, code: err.code, ...(err.detail ? { detail: err.detail } : {}) });
    }
  };

  function providerOf(req: Request): string | null {
    const p = new URL(req.url).searchParams.get("provider");
    if (p && byId.has(p)) return p;
    const m = /^\/orders\/(cn|ex|oc)-/.exec(new URL(req.url).pathname);
    return m ? (byPrefix.get(m[1])?.id ?? null) : null;
  }
}
