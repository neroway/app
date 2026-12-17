/**
 * NEAR Intents 1Click: the leg A hop, ETH on one served chain to ETH on another. Amounts are integer
 * strings in wei, so they are exact. Quotes are dry; `create` asks for a real quote, whose deposit address is the
 * order. Status is read by that address (key-free, `GET /v0/status`). Without `ONECLICK_API_KEY` 1Click adds 25 bps
 * on top of its fee (docs, read 2026-12-14). No markup is taken on the hop (it is taken on the Monero order).
 * Shapes: the 1Click OpenAPI 0.1.10 and `test/fixtures/oneclick-*.json`.
 */
import { call, type Upstream } from "../http.ts";
import { ProxyError, sameAddress, type Adapter, type Asset, type CreateRequest, type Order, type OrderStatus, type Quote } from "../types.ts";

const ASSET: Record<number, string> = { 4663: "nep141:hood.omft.near", 42161: "nep141:arb.omft.near", 8453: "nep141:base.omft.near" };
const CHAIN_OF: Record<string, number> = Object.fromEntries(Object.entries(ASSET).map(([k, v]) => [v, Number(k)]));

const STATUS: Record<string, OrderStatus> = {
  PENDING_DEPOSIT: "waiting",
  KNOWN_DEPOSIT_TX: "confirming",
  PROCESSING: "exchanging",
  SUCCESS: "finished",
  INCOMPLETE_DEPOSIT: "hold",
  REFUNDED: "refunded",
  FAILED: "failed",
};

/**
 * Dry quotes need a recipient and a refund address that are never used, since a dry quote has no deposit address.
 * 1Click refuses the 0x…dEaD burn address ("recipient is not valid", 2026-12-14); this one is the address the measurements used.
 */
const DRY_ADDRESS = "0x2222222222222222222222222222222222222222";
const SLIPPAGE_BPS = 100;
/** How long the user has to send the deposit after the order opens. */
const DEADLINE_MS = 60 * 60 * 1000;

interface QuoteRequest { originAsset: string; destinationAsset: string; amount: string; recipient: string; refundTo: string }
interface QuoteResponse {
  quoteRequest: QuoteRequest;
  quote: { amountIn: string; amountOut: string; depositAddress?: string; depositMemo?: string };
}
interface StatusResponse {
  status: string;
  quoteResponse: QuoteResponse;
  swapDetails: {
    amountOut?: string | null;
    originChainTxHashes?: { hash: string }[];
    destinationChainTxHashes?: { hash: string }[];
  };
}

export class OneClick implements Adapter {
  readonly id = "oneclick";
  readonly prefix = "oc";
  readonly markupBps = 0;
  private readonly up: Upstream;
  private readonly base: string;
  private readonly key: string | null;
  private readonly minWei: bigint;

  constructor(up: Upstream, key: string | null, minWei: bigint, base = "https://1click.chaindefuser.com") {
    this.up = up;
    this.key = key;
    this.minWei = minWei;
    this.base = base;
  }

  private get headers(): Record<string, string> {
    return { "content-type": "application/json", ...(this.key ? { "x-api-key": this.key } : {}) };
  }

  serves(from: Asset, to: Asset) {
    return from.kind === "eth" && to.kind === "eth" && from.chainId !== to.chainId;
  }

  private body(from: Asset, to: Asset, amount: bigint, dry: boolean, recipient: string, refundTo: string) {
    if (from.kind !== "eth" || to.kind !== "eth") throw new ProxyError(400, "bad_pair", "This exchange does not carry that pair.");
    return JSON.stringify({
      dry, swapType: "EXACT_INPUT", slippageTolerance: SLIPPAGE_BPS,
      originAsset: ASSET[from.chainId], depositType: "ORIGIN_CHAIN",
      destinationAsset: ASSET[to.chainId], amount: amount.toString(),
      refundTo, refundType: "ORIGIN_CHAIN", recipient, recipientType: "DESTINATION_CHAIN",
      deadline: new Date(Date.now() + DEADLINE_MS).toISOString(),
    });
  }

  async quote(from: Asset, to: Asset, amount: bigint): Promise<Quote> {
    const r = (await call<QuoteResponse>(this.up, `${this.base}/v0/quote`, { method: "POST", headers: this.headers, body: this.body(from, to, amount, true, DRY_ADDRESS, DRY_ADDRESS) }))!;
    return { amountOut: BigInt(r.quote.amountOut).toString(), min: this.minWei.toString(), max: "0", validUntil: Math.floor(Date.now() / 1000) + 120 };
  }

  async create(from: Asset, to: Asset, req: CreateRequest): Promise<Order> {
    if (req.amount < this.minWei) throw new ProxyError(400, "out_of_range", "The amount is below this exchange's minimum.");
    const r = (await call<QuoteResponse>(this.up, `${this.base}/v0/quote`, { method: "POST", headers: this.headers, body: this.body(from, to, req.amount, false, req.payout, req.refund) }))!;
    if (r.quote.depositMemo) throw new ProxyError(502, "provider_mismatch", "The exchange asked for a deposit memo; this order is not used.");
    const o = this.order(r, r.quote.depositAddress ?? "", "PENDING_DEPOSIT", null);
    const bad: string[] = [];
    if (o.from !== from.code) bad.push("from");
    if (o.to !== to.code) bad.push("to");
    if (!sameAddress(o.payout, req.payout)) bad.push("payout");
    if (!sameAddress(o.refund, req.refund)) bad.push("refund");
    if (o.depositAmount !== req.amount.toString()) bad.push("depositAmount");
    if (!/^0x[0-9a-fA-F]{40}$/.test(o.depositAddress)) bad.push("depositAddress");
    if (bad.length) throw new ProxyError(502, "provider_mismatch", `The exchange changed this order (${bad.join(", ")}); it is not used.`);
    return o;
  }

  async status(providerId: string): Promise<Order | null> {
    if (!/^0x[0-9a-fA-F]{40}$/.test(providerId)) return null;
    const s = await call<StatusResponse>(this.up, `${this.base}/v0/status?depositAddress=${providerId}`, { headers: this.headers, notFoundIsNull: true });
    if (!s) return null;
    return this.order(s.quoteResponse, providerId, s.status, s.swapDetails);
  }

  private order(r: QuoteResponse, depositAddress: string, status: string, d: StatusResponse["swapDetails"] | null): Order {
    const q = r.quoteRequest;
    const from = CHAIN_OF[q.originAsset];
    const to = CHAIN_OF[q.destinationAsset];
    if (!from || !to || !/^\d+$/.test(r.quote.amountIn)) throw new ProxyError(502, "provider_format", "The exchange answered in an unexpected format.");
    return {
      orderId: `${this.prefix}-${depositAddress}`,
      provider: this.id,
      from: `eth@${from}`,
      to: `eth@${to}`,
      depositAddress,
      depositAmount: BigInt(r.quote.amountIn).toString(),
      payout: q.recipient,
      refund: q.refundTo,
      status: STATUS[status] ?? "hold",
      payinHash: d?.originChainTxHashes?.[0]?.hash ?? null,
      payoutHash: d?.destinationChainTxHashes?.[0]?.hash ?? null,
      amountOut: d?.amountOut && /^\d+$/.test(d.amountOut) && status === "SUCCESS" ? d.amountOut : null,
    };
  }
}
