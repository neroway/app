/**
 * Exolix, API v2. Serves ETH on Arbitrum to and from Monero (it lists no Robinhood Chain and no Base ETH). Quotes,
 * creates and status reads work without a key (read 2026-12-14: rate 200, a create with an empty body answered 400
 * with field errors, not 401; an unknown transaction id answers 404). With `EXOLIX_API_KEY` the orders carry the
 * affiliate account and its fee; without it `markupBps` is 0 and the adapter cannot serve leg A.
 */
import { call, qs, type Upstream } from "../http.ts";
import { checkFloatSafe, fromUnits, toUnits } from "../units.ts";
import { ProxyError, decimalsOf, type Adapter, type Asset, type CreateRequest, type Order, type OrderStatus, type Quote } from "../types.ts";
import { checkCreated } from "./changenow.ts";

const NETWORK: Record<number, string> = { 42161: "ARBITRUM" };
const CHAIN_OF: Record<string, number> = { ARBITRUM: 42161 };

const STATUS: Record<string, OrderStatus> = {
  wait: "waiting",
  confirmation: "confirming",
  confirmed: "exchanging",
  exchanging: "exchanging",
  sending: "sending",
  success: "finished",
  overdue: "failed",
  refunded: "refunded",
};

const cur = (a: Asset) => (a.kind === "xmr" ? { c: "XMR", n: "XMR" } : { c: "ETH", n: NETWORK[a.chainId] });

interface Coin { coinCode: string; network: string }
interface Rate { fromAmount: number; toAmount: number; message: string | null; minAmount: number | null; maxAmount: number | null }
interface Tx {
  id: string; amount: number; amountTo: number | null; coinFrom: Coin; coinTo: Coin; depositAddress: string;
  depositExtraId: string | null; withdrawalAddress: string; refundAddress: string | null;
  hashIn: { hash: string | null } | null; hashOut: { hash: string | null } | null; status: string;
}

function assetOf(c: Coin | undefined): string {
  if (c?.coinCode === "XMR" && c.network === "XMR") return "xmr";
  if (c?.coinCode === "ETH" && CHAIN_OF[c.network]) return `eth@${CHAIN_OF[c.network]}`;
  throw new ProxyError(502, "provider_format", "The exchange answered in an unexpected format.");
}

export class Exolix implements Adapter {
  readonly id = "exolix";
  readonly prefix = "ex";
  readonly markupBps: number;
  private readonly up: Upstream;
  private readonly base: string;
  private readonly key: string | null;

  constructor(up: Upstream, key: string | null, markupBps: number, base = "https://exolix.com") {
    this.up = up;
    this.key = key;
    this.markupBps = key ? markupBps : 0;
    this.base = base;
  }

  private get headers(): Record<string, string> {
    return { "content-type": "application/json", ...(this.key ? { authorization: this.key } : {}) };
  }

  serves(from: Asset, to: Asset) {
    const eth = from.kind === "eth" ? from : to.kind === "eth" ? to : null;
    return (from.kind === "eth") !== (to.kind === "eth") && !!eth && eth.kind === "eth" && !!NETWORK[eth.chainId];
  }

  async quote(from: Asset, to: Asset, amount: bigint): Promise<Quote> {
    checkFloatSafe(amount);
    const f = cur(from);
    const t = cur(to);
    const r = (await call<Rate>(this.up, `${this.base}/api/v2/rate?${qs({ coinFrom: f.c, networkFrom: f.n, coinTo: t.c, networkTo: t.n, amount: fromUnits(amount, decimalsOf(from)), rateType: "float" })}`, { headers: this.headers }))!;
    return {
      // below the minimum Exolix answers toAmount 0 with a message; the browser skips a quote that delivers nothing
      amountOut: r.toAmount ? toUnits(r.toAmount, decimalsOf(to)).toString() : "0",
      min: r.minAmount == null ? "0" : toUnits(r.minAmount, decimalsOf(from)).toString(),
      max: r.maxAmount == null ? "0" : toUnits(r.maxAmount, decimalsOf(from)).toString(),
      validUntil: Math.floor(Date.now() / 1000) + 120,
    };
  }

  async create(from: Asset, to: Asset, req: CreateRequest): Promise<Order> {
    checkFloatSafe(req.amount);
    const f = cur(from);
    const t = cur(to);
    const tx = (await call<Tx>(this.up, `${this.base}/api/v2/transactions`, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify({
        coinFrom: f.c, networkFrom: f.n, coinTo: t.c, networkTo: t.n, amount: Number(fromUnits(req.amount, decimalsOf(from))),
        withdrawalAddress: req.payout, withdrawalExtraId: "", refundAddress: req.refund, refundExtraId: "", rateType: "float",
      }),
    }))!;
    if (tx.depositExtraId) throw new ProxyError(502, "provider_mismatch", "The exchange asked for a deposit memo; this order is not used.");
    const o = this.order(tx);
    checkCreated(o, from, to, req);
    return o;
  }

  async status(providerId: string): Promise<Order | null> {
    if (!/^[a-zA-Z0-9]{6,40}$/.test(providerId)) return null;
    const tx = await call<Tx>(this.up, `${this.base}/api/v2/transactions/${providerId}`, { headers: this.headers, notFoundIsNull: true });
    return tx ? this.order(tx) : null;
  }

  private order(tx: Tx): Order {
    const from = assetOf(tx.coinFrom);
    const to = assetOf(tx.coinTo);
    return {
      orderId: `${this.prefix}-${tx.id}`,
      provider: this.id,
      from,
      to,
      depositAddress: tx.depositAddress,
      depositAmount: toUnits(tx.amount, from === "xmr" ? 12 : 18).toString(),
      payout: tx.withdrawalAddress,
      refund: tx.refundAddress ?? "",
      status: STATUS[tx.status] ?? "hold",
      payinHash: tx.hashIn?.hash || null,
      payoutHash: tx.hashOut?.hash || null,
      amountOut: tx.amountTo == null || !["sending", "success"].includes(tx.status) ? null : toUnits(tx.amountTo, to === "xmr" ? 12 : 18).toString(),
    };
  }
}
