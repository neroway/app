/**
 * Typed seams between the UI and the parts wired later: the keystore, the Monero worker, the provider proxy, the
 * relayer and the contracts. Every surface reads through these. Until a seam is wired its implementation answers with
 * a neutral value (empty list or null) and the UI shows a plain state; nothing here invents a figure.
 */
import type { ChainId } from "../chains";
import type { DelayBand } from "../score";

export type Address = `0x${string}`;
export type Hex = `0x${string}`;

/** */
export type RouteState =
  | "DRAFT"
  | "SIGNED"
  | "LEG_A_OPEN"
  | "LEG_A_HOP"
  | "LEG_A_PAID"
  | "W1_READY"
  | "SPLIT_SENT"
  | "W2_READY"
  | "LEG_B_OPEN"
  | "PAID"
  | "SCHEDULED"
  | "DONE"
  | "LEG_A_REFUNDED"
  | "LEG_A_HELD"
  | "LEG_B_REFUNDED"
  | "LEG_B_HELD";

export type AssetKind = "native" | "stable" | "stock" | "token";

export interface Asset {
  symbol: string;
  name: string;
  chainId: ChainId;
  kind: AssetKind;
  /** The exchange pays this asset out directly (immediate payout). */
  directPayout: boolean;
  /** Can be sent into a route. */
  source: boolean;
}

export type DestinationKind = "send" | "stock";

export interface Schedule {
  kind: "now" | "once" | "recurring";
  /** Unix seconds of the first release; null for "now". */
  startsAt: number | null;
  every: "day" | "week" | null;
  count: number | null;
}

export interface Destination {
  id: string;
  kind: DestinationKind;
  chainId: ChainId;
  asset: string;
  address: Address | "";
  /** Share of the route in percent, 1 to 100. */
  share: number;
  schedule: Schedule;
}

export interface RouteDraft {
  sourceChain: ChainId;
  sourceAsset: string;
  amount: string;
  destinations: Destination[];
  split: 1 | 2 | 3 | 4;
  delay: DelayBand;
  spread: boolean;
  /** Where the final sweep sends any remainder. Defaults to the source address. */
  fallback: Address | "";
}

export interface WalletProgress {
  label: string;
  confirmations: number | null;
  required: number | null;
}

export interface RouteRecord {
  id: string;
  createdAt: number;
  state: RouteState;
  draft: RouteDraft;
  w1: WalletProgress;
  w2: WalletProgress[];
  /** Next action time for the relayer, unix seconds. */
  nextAt: number | null;
}

/** Keystore plus Monero worker. Lists the routes this browser holds. */
export interface RouteStore {
  readonly wired: boolean;
  list(): Promise<RouteRecord[]>;
}

export interface Quote {
  receive: string;
  feeBps: number;
  validUntil: number;
}

/** Provider proxy plus EIP-712 order signing. */
export interface RoutePlanner {
  readonly wired: boolean;
  quote(draft: RouteDraft): Promise<Quote | null>;
  sign(draft: RouteDraft): Promise<{ routeId: Hex } | null>;
}

/** Destination history for the F2 score, read through each chain's public RPC. */
export interface DestinationCheck {
  address: Address;
  chainId: ChainId;
  nonce: number;
  hasBalance: boolean;
  hasCode: boolean;
}

export interface BurnReport {
  n: number;
  weekStart: number;
  weekEnd: number;
  feesReceivedEth: string;
  buybackEth: string;
  tokensBought: string;
  tokensBurned: string;
  burnTx: Hex;
}

export interface TreasuryAddress {
  coin: string;
  chainId: ChainId;
  address: Address;
}

/** BuybackVault and treasury reads. */
export interface BurnSource {
  readonly wired: boolean;
  list(): Promise<BurnReport[]>;
  treasury(): Promise<TreasuryAddress[]>;
}

export interface ContractEntry {
  name: string;
  role: string;
  chains: ChainId[];
  address: Partial<Record<ChainId, Address>>;
}

export interface ExchangeRecord {
  pair: string;
  started: number;
  paid: number;
  medianMinutes: number;
}

/** Health monitor, published weekly. */
export interface ExchangeHealthSource {
  readonly wired: boolean;
  week(): Promise<ExchangeRecord[] | null>;
}

export interface ChainSnapshot {
  chainId: ChainId;
  height: bigint;
  gasGwei: number;
  readAt: number;
}
