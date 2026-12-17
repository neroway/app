/**
 * The proxy's wire types. They match the browser client
 * `web/src/lib/app/exchange.ts`, so the browser cannot tell the simulator and the real proxy apart.
 *
 * Asset codes: "xmr" and "eth@<chainId>". Amounts are decimal strings in the asset's smallest unit (wei, piconero).
 */
export type OrderStatus = "waiting" | "confirming" | "exchanging" | "sending" | "finished" | "failed" | "refunded" | "hold";

export interface Quote {
  amountOut: string;
  min: string;
  /** "0" means the provider names no maximum. */
  max: string;
  validUntil: number;
}

export interface Order {
  /** `<provider prefix>-<the provider's own id>`, so host B can route a status read without any stored state. */
  orderId: string;
  provider: string;
  from: string;
  to: string;
  depositAddress: string;
  depositAmount: string;
  payout: string;
  refund: string;
  status: OrderStatus;
  payinHash: string | null;
  payoutHash: string | null;
  amountOut: string | null;
}

export interface CreateRequest {
  from: string;
  to: string;
  amount: bigint;
  payout: string;
  refund: string;
  markupBps: number;
}

export interface Adapter {
  /** The name the browser uses: "changenow", "exolix", "oneclick". */
  readonly id: string;
  /** The orderId prefix, unique per adapter. */
  readonly prefix: string;
  /**
   * The markup the provider account applies on ETH to Monero orders, in basis points. An adapter with 0 cannot
   * serve leg A.
   */
  readonly markupBps: number;
  /** Whether this adapter carries the pair at all; the handler answers `bad_pair` otherwise. */
  serves(from: Asset, to: Asset): boolean;
  quote(from: Asset, to: Asset, amount: bigint): Promise<Quote>;
  create(from: Asset, to: Asset, req: CreateRequest): Promise<Order>;
  /** The provider's own id (the orderId without its prefix). Null when the provider does not know the order. */
  status(providerId: string): Promise<Order | null>;
}

export class ProxyError extends Error {
  readonly status: number;
  readonly code: string;
  /** Text from the provider, passed to the browser only, never logged. */
  readonly detail: string | null;
  constructor(status: number, code: string, message: string, detail: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export type Asset = { kind: "xmr"; code: "xmr" } | { kind: "eth"; chainId: number; code: string };

export const CHAINS = [4663, 42161, 8453] as const;

export function parseAsset(a: unknown): Asset {
  if (a === "xmr") return { kind: "xmr", code: "xmr" };
  const m = typeof a === "string" ? /^eth@(\d{1,7})$/.exec(a) : null;
  if (m && (CHAINS as readonly number[]).includes(Number(m[1]))) return { kind: "eth", chainId: Number(m[1]), code: a as string };
  throw new ProxyError(400, "bad_asset", "This asset is not served.");
}

export const decimalsOf = (a: Asset) => (a.kind === "xmr" ? 12 : 18);

const EVM = /^0x[0-9a-fA-F]{40}$/;
/** Mainnet standard (4), subaddress (8) or integrated (4, 106 characters) Monero address, base58. */
const XMR = /^[48][1-9A-HJ-NP-Za-km-z]{94}([1-9A-HJ-NP-Za-km-z]{11})?$/;

/** An address of the asset's chain, or throws. EVM addresses compare by value elsewhere, so case is not checked here. */
export function checkAddress(a: Asset, v: unknown, what: "payout" | "refund"): string {
  const ok = typeof v === "string" && (a.kind === "xmr" ? XMR.test(v) : EVM.test(v));
  if (!ok) throw new ProxyError(400, `bad_${what}`, `The ${what} address is not a ${a.kind === "xmr" ? "Monero" : "Ethereum"} address.`);
  return v as string;
}

/** Same address: EVM by value (any case), anything else exactly. */
export function sameAddress(x: unknown, y: unknown): boolean {
  if (typeof x !== "string" || typeof y !== "string") return false;
  if (EVM.test(x) && EVM.test(y)) return x.toLowerCase() === y.toLowerCase();
  return x === y;
}
