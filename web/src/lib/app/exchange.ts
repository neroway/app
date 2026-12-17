/**
 * Exchange proxy client. An order is created on host A and read back from host B; the route proceeds only
 * when both answers match the request and each other on every field that decides where money goes. Asset
 * codes: "xmr" and "eth@<chainId>".
 *
 * Two steps, so a retry never opens a second order: `createOnA` returns host A's answer, which the runner
 * stores before anything else; `verifyOnB` reads host B for that stored order id. A disagreement is final for the
 * order (`ExchangeMismatch`); host B not answering is not, and only the status read is retried.
 */
import { getAddress, isAddress } from "viem";
import type { RuntimeConfig } from "../runtime";
import type { ExchangeLeg } from "./types";

export interface ExchangeQuote {
  amountOut: string;
  min: string;
  max: string;
  validUntil: number;
}

export interface OrderRequest {
  /** The adapter that serves this order (the leg planner's pick). */
  provider: string;
  from: string;
  to: string;
  /** Amount the browser asks to deposit, in the from-asset's smallest unit. */
  amount: string;
  payout: string;
  refund: string;
  markupBps: number;
}

/** The two hosts, or one host and the request, disagree: the order must not be used, and no new one is opened. */
export class ExchangeMismatch extends Error {
  readonly fields: string[];
  constructor(fields: string[]) {
    super(`The two exchange hosts disagree on this order (${fields.join(", ")}). The route stops here and opens no new order.`);
    this.name = "ExchangeMismatch";
    this.fields = fields;
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error ?? `The exchange did not answer (${r.status}).`);
  return j as T;
}

/** Both APP-5 hosts; refused when they are the same host, which would make the second read no check at all. */
export function hosts(c: RuntimeConfig) {
  if (!c.exchange) throw new Error("No exchange is served here.");
  const norm = (u: string) => u.replace(/\/+$/, "").toLowerCase();
  if (norm(c.exchange.a) === norm(c.exchange.b)) throw new Error("This site names one exchange host twice; routes stay closed.");
  return c.exchange;
}

/** EVM addresses compare by value (any case); Monero addresses and order ids compare exactly. */
function sameAddress(x: unknown, y: unknown): boolean {
  if (typeof x !== "string" || typeof y !== "string") return false;
  if (isAddress(x, { strict: false }) && isAddress(y, { strict: false })) return getAddress(x) === getAddress(y);
  return x === y;
}

function sameAmount(x: unknown, y: unknown): boolean {
  if (typeof x !== "string" || typeof y !== "string" || !/^\d+$/.test(x) || !/^\d+$/.test(y)) return false;
  return BigInt(x) === BigInt(y);
}

/**
 * Every field of one host's answer that decides where money goes, against the request: the provider, asset and chain
 * both ways, payout, refund and the amount the user will be asked to send. Returns the names of the fields that differ.
 */
export function differsFromRequest(o: OrderRequest, x: ExchangeLeg): string[] {
  const bad: string[] = [];
  if (typeof x.orderId !== "string" || !x.orderId) bad.push("orderId");
  if (x.provider !== o.provider) bad.push("provider");
  if (x.from !== o.from) bad.push("from");
  if (x.to !== o.to) bad.push("to");
  if (!sameAddress(x.payout, o.payout)) bad.push("payout");
  if (!sameAddress(x.refund, o.refund)) bad.push("refund");
  if (!sameAmount(x.depositAmount, o.amount)) bad.push("depositAmount");
  if (typeof x.depositAddress !== "string" || !x.depositAddress) bad.push("depositAddress");
  return bad;
}

/** Host B's answer against host A's: the same order on every field, the deposit address above all. */
export function differsBetweenHosts(a: ExchangeLeg, b: ExchangeLeg): string[] {
  const bad: string[] = [];
  if (b.orderId !== a.orderId) bad.push("orderId");
  if (b.provider !== a.provider) bad.push("provider");
  if (!sameAddress(b.depositAddress, a.depositAddress)) bad.push("depositAddress");
  if (b.from !== a.from) bad.push("from");
  if (b.to !== a.to) bad.push("to");
  if (!sameAddress(b.payout, a.payout)) bad.push("payout");
  if (!sameAddress(b.refund, a.refund)) bad.push("refund");
  if (!sameAmount(b.depositAmount, a.depositAmount)) bad.push("depositAmount");
  return bad;
}

/** The full APP-5 rule: host A against the request, host B against the request and against host A. */
export function verifyAnswers(o: OrderRequest, a: ExchangeLeg, b: ExchangeLeg): ExchangeLeg {
  const bad = [...new Set([...differsFromRequest(o, a).map((f) => `host A ${f}`), ...differsFromRequest(o, b).map((f) => `host B ${f}`), ...differsBetweenHosts(a, b).map((f) => `hosts ${f}`)])];
  if (bad.length) throw new ExchangeMismatch(bad);
  return { ...a, status: b.status, payinHash: b.payinHash, payoutHash: b.payoutHash, amountOut: b.amountOut };
}

/** The adapters this host offers, in tie order. A host that names none serves ChangeNOW only. */
export function providersOf(c: RuntimeConfig): string[] {
  return c.exchange?.providers?.length ? c.exchange.providers : ["changenow"];
}

export function quote(c: RuntimeConfig, provider: string, from: string, to: string, amount: string): Promise<ExchangeQuote> {
  const q = new URLSearchParams({ provider, from, to, amount });
  return call<ExchangeQuote>(`${hosts(c).a}/quote?${q}`);
}

/** Opens the order on host A and checks host A's answer against the request. The caller stores it before `verifyOnB`. */
export async function createOnA(c: RuntimeConfig, o: OrderRequest): Promise<ExchangeLeg> {
  const a = await call<ExchangeLeg>(`${hosts(c).a}/orders`, { method: "POST", body: JSON.stringify(o) });
  const bad = differsFromRequest(o, a);
  if (bad.length) throw new ExchangeMismatch(bad.map((f) => `host A ${f}`));
  return a;
}

/** Reads the stored order on host B and applies the APP-5 rule. Host B not answering throws a plain Error (retry). */
export async function verifyOnB(c: RuntimeConfig, o: OrderRequest, a: ExchangeLeg): Promise<ExchangeLeg> {
  const b = await call<ExchangeLeg>(`${hosts(c).b}/orders/${encodeURIComponent(a.orderId)}`);
  return verifyAnswers(o, a, b);
}

/**
 * A later status answer against the order on record: every field that decides where money goes, but not the amount.
 * Once the deposit is in, the provider reports what it received, which differs from the order whenever the sender
 * paid its fee out of the amount: a W2 sweep sends the balance less the Monero fee (mainnet route 1, 2026-12-15: order
 * 0.045 XMR, received 0.0449693, and every read after the exchange stopped the route at LEG_B_OPEN). The amount stays
 * in the APP-5 check before any deposit (`verifyAnswers`).
 */
export function differsInStatus(leg: ExchangeLeg, b: ExchangeLeg): string[] {
  return differsBetweenHosts(leg, b).filter((f) => f !== "depositAmount");
}

/** Status of a verified order, from host B, checked against the order on record so a later answer cannot move it. */
export async function status(c: RuntimeConfig, leg: ExchangeLeg): Promise<ExchangeLeg> {
  const b = await call<ExchangeLeg>(`${hosts(c).b}/orders/${encodeURIComponent(leg.orderId)}`);
  const bad = differsInStatus(leg, b);
  if (bad.length) throw new ExchangeMismatch(bad.map((f) => `hosts ${f}`));
  return b;
}
