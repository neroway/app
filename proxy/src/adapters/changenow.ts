/**
 * ChangeNOW, API v2, keyed (`x-changenow-api-key`). Serves ETH on Robinhood Chain ("hood"), Arbitrum and Base to and
 * from Monero, standard (floating) flow. The partner fee is set on the account, not per order, so `markupBps` is the
 * fee agreed with ChangeNOW. Shapes read live on 2026-12-14 (currencies, range, estimated-amount, by-id
 * error) and in `test/fixtures/changenow-*.json`.
 */
import { call, qs, type Upstream } from "../http.ts";
import { checkFloatSafe, fromUnits, toUnits } from "../units.ts";
import { ProxyError, decimalsOf, sameAddress, type Adapter, type Asset, type CreateRequest, type Order, type OrderStatus, type Quote } from "../types.ts";

const NETWORK: Record<number, string> = { 4663: "hood", 42161: "arbitrum", 8453: "base" };
const CHAIN_OF: Record<string, number> = { hood: 4663, arbitrum: 42161, base: 8453 };

const STATUS: Record<string, OrderStatus> = {
  new: "waiting",
  waiting: "waiting",
  confirming: "confirming",
  exchanging: "exchanging",
  sending: "sending",
  finished: "finished",
  failed: "failed",
  refunded: "refunded",
  verifying: "hold",
};

const cur = (a: Asset) => (a.kind === "xmr" ? { c: "xmr", n: "xmr" } : { c: "eth", n: NETWORK[a.chainId] });

function assetOf(currency: unknown, network: unknown): string {
  if (currency === "xmr" && network === "xmr") return "xmr";
  if (currency === "eth" && typeof network === "string" && CHAIN_OF[network]) return `eth@${CHAIN_OF[network]}`;
  throw new ProxyError(502, "provider_format", "The exchange answered in an unexpected format.");
}

interface Estimate { fromAmount: number; toAmount: number }
interface Range { minAmount: number | null; maxAmount: number | null }
interface Created {
  id: string; fromAmount: number; payinAddress: string; payinExtraId?: string | null; payoutAddress: string;
  refundAddress?: string | null; fromCurrency: string; fromNetwork: string; toCurrency: string; toNetwork: string;
}
interface ById {
  id: string; status: string; fromCurrency: string; fromNetwork: string; toCurrency: string; toNetwork: string;
  expectedAmountFrom: number | null; amountFrom: number | null; amountTo: number | null; payinAddress: string;
  payinExtraId?: string | null; payoutAddress: string; refundAddress: string | null; payinHash: string | null; payoutHash: string | null;
}

export class ChangeNow implements Adapter {
  readonly id = "changenow";
  readonly prefix = "cn";
  readonly markupBps: number;
  private readonly up: Upstream;
  private readonly base: string;
  private readonly key: string;
  private readonly keyNoFee: string | null;

  /**
   * `key` carries the account's partner fee (`markupBps`) and serves leg A, ETH to Monero. ChangeNOW sets the fee
   * per API key, so `keyNoFee` (a second key of the same account at 0 %) serves every other order: without it those
   * orders would carry the leg A fee too. Without `keyNoFee`, `key` serves everything.
   */
  constructor(up: Upstream, key: string, markupBps: number, base = "https://api.changenow.io", keyNoFee: string | null = null) {
    this.up = up;
    this.key = key;
    this.keyNoFee = keyNoFee;
    this.markupBps = markupBps;
    this.base = base;
  }

  private headersFor(key: string) {
    return { "x-changenow-api-key": key, "content-type": "application/json" };
  }

  /** The key for an order of this direction: the fee key for leg A only. */
  private keyFor(from: Asset, to: Asset): string {
    return from.kind === "eth" && to.kind === "xmr" ? this.key : (this.keyNoFee ?? this.key);
  }

  serves(from: Asset, to: Asset) {
    return (from.kind === "eth") !== (to.kind === "eth");
  }

  async quote(from: Asset, to: Asset, amount: bigint): Promise<Quote> {
    checkFloatSafe(amount);
    const f = cur(from);
    const t = cur(to);
    const pair = { fromCurrency: f.c, toCurrency: t.c, fromNetwork: f.n, toNetwork: t.n, flow: "standard" };
    const headers = this.headersFor(this.keyFor(from, to));
    const [est, range] = await Promise.all([
      call<Estimate>(this.up, `${this.base}/v2/exchange/estimated-amount?${qs({ ...pair, fromAmount: fromUnits(amount, decimalsOf(from)), type: "direct" })}`, { headers }),
      call<Range>(this.up, `${this.base}/v2/exchange/range?${qs(pair)}`, { headers }),
    ]);
    return {
      amountOut: toUnits(est!.toAmount, decimalsOf(to)).toString(),
      min: range!.minAmount == null ? "0" : toUnits(range!.minAmount, decimalsOf(from)).toString(),
      max: range!.maxAmount == null ? "0" : toUnits(range!.maxAmount, decimalsOf(from)).toString(),
      validUntil: Math.floor(Date.now() / 1000) + 120,
    };
  }

  async create(from: Asset, to: Asset, req: CreateRequest): Promise<Order> {
    checkFloatSafe(req.amount);
    const f = cur(from);
    const t = cur(to);
    const c = (await call<Created>(this.up, `${this.base}/v2/exchange`, {
      method: "POST",
      headers: this.headersFor(this.keyFor(from, to)),
      body: JSON.stringify({
        fromCurrency: f.c, toCurrency: t.c, fromNetwork: f.n, toNetwork: t.n,
        fromAmount: Number(fromUnits(req.amount, decimalsOf(from))), toAmount: "",
        address: req.payout, extraId: "", refundAddress: req.refund, refundExtraId: "",
        userId: "", payload: "", contactEmail: "", flow: "standard", type: "direct", rateId: "",
      }),
    }))!;
    const o: Order = {
      orderId: `${this.prefix}-${c.id}`,
      provider: this.id,
      from: assetOf(c.fromCurrency, c.fromNetwork),
      to: assetOf(c.toCurrency, c.toNetwork),
      depositAddress: c.payinAddress,
      depositAmount: toUnits(c.fromAmount, decimalsOf(from)).toString(),
      payout: c.payoutAddress,
      refund: c.refundAddress ?? "",
      status: "waiting",
      payinHash: null,
      payoutHash: null,
      amountOut: null,
    };
    if (c.payinExtraId) throw new ProxyError(502, "provider_mismatch", "The exchange asked for a deposit memo; this order is not used.");
    checkCreated(o, from, to, req);
    return o;
  }

  async status(providerId: string): Promise<Order | null> {
    if (!/^[a-zA-Z0-9]{6,40}$/.test(providerId)) return null;
    // An order is read with the key that opened it; the order id does not say which, so the fee key is asked first.
    let b: ById | null = null;
    for (const key of this.keyNoFee ? [this.key, this.keyNoFee] : [this.key]) {
      b = await this.byId(providerId, key);
      if (b) break;
    }
    if (!b) return null;
    const from = assetOf(b.fromCurrency, b.fromNetwork);
    const to = assetOf(b.toCurrency, b.toNetwork);
    const fromDec = from === "xmr" ? 12 : 18;
    const toDec = to === "xmr" ? 12 : 18;
    const expected = b.expectedAmountFrom ?? b.amountFrom;
    if (expected == null) throw new ProxyError(502, "provider_format", "The exchange answered in an unexpected format.");
    return {
      orderId: `${this.prefix}-${b.id}`,
      provider: this.id,
      from,
      to,
      depositAddress: b.payinAddress,
      depositAmount: toUnits(expected, fromDec).toString(),
      payout: b.payoutAddress,
      refund: b.refundAddress ?? "",
      status: STATUS[b.status] ?? "hold",
      payinHash: b.payinHash || null,
      payoutHash: b.payoutHash || null,
      amountOut: b.amountTo == null ? null : toUnits(b.amountTo, toDec).toString(),
    };
  }

  private async byId(providerId: string, key: string): Promise<ById | null> {
    try {
      return await call<ById>(this.up, `${this.base}/v2/exchange/by-id?${qs({ id: providerId })}`, { headers: this.headersFor(key), notFoundIsNull: true });
    } catch (e) {
      // an unknown id answers 400 {"error":"not_valid_params","message":"Not valid ID"} (read 2026-12-14)
      if (e instanceof ProxyError && e.code === "provider_refused" && /not valid id/i.test(e.detail ?? "")) return null;
      throw e;
    }
  }
}

/**
 * Host A's own check of a fresh order against the request, before the browser sees it: the provider must have kept
 * the pair, the payout, the refund and the amount. The browser checks the same fields again on both hosts.
 */
export function checkCreated(o: Order, from: Asset, to: Asset, req: CreateRequest): void {
  const bad: string[] = [];
  if (o.from !== from.code) bad.push("from");
  if (o.to !== to.code) bad.push("to");
  if (!sameAddress(o.payout, req.payout)) bad.push("payout");
  if (!sameAddress(o.refund, req.refund)) bad.push("refund");
  if (o.depositAmount !== req.amount.toString()) bad.push("depositAmount");
  if (!o.depositAddress) bad.push("depositAddress");
  if (bad.length) throw new ProxyError(502, "provider_mismatch", `The exchange changed this order (${bad.join(", ")}); it is not used.`);
}
