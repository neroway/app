/** Route records the route app keeps in this browser's IndexedDB. Public data only: no seed, no private key. */
import type { RouteDraft, RouteState } from "../data/types";
import type { OrderMessage } from "@/engine/protocol";
import type { MoneroLabel } from "@/engine/keys";
import type { OrderRequest } from "./exchange";

export type Hex = `0x${string}`;
export type W2Label = Exclude<MoneroLabel, "W1">;
export const W2_LABELS: W2Label[] = ["W2a", "W2b", "W2c", "W2d"];

export interface ExchangeLeg {
  orderId: string;
  /** The adapter that serves the order; absent on older records. */
  provider?: string;
  depositAddress: string;
  /** Amount to send, in the from-asset's smallest unit (wei or piconero). */
  depositAmount: string;
  payout: string;
  refund: string;
  from: string;
  to: string;
  /** Exchange status as host B (or the key-free read) reports it. */
  status: string;
  payinHash: string | null;
  payoutHash: string | null;
  amountOut: string | null;
}

/** Host A's answer, stored before host B is read, so a retry reads the same order and never opens another (M4). */
export interface PendingOrder {
  request: OrderRequest;
  a: ExchangeLeg;
  /** Host B reads that failed so far; the next one waits `retryAt` (backoff). */
  tries: number;
  retryAt: number;
}

export interface W2Plan {
  label: W2Label;
  destinationId: string;
  chainId: number;
  /** The provider the leg planner picked for this destination's exchange out; absent on older records. */
  provider?: string;
  /** Planned piconero for this W2; set at the split. */
  amount: string | null;
  /** Unix ms when leg B may start, set once the W2 reaches its threshold (random delay). */
  legBAt: number | null;
  confirmations: number;
  legB: ExchangeLeg | null;
  legBPending?: PendingOrder | null;
  sweepHashes: string[];
  /** Refunds of this W2's exchange out so far; one new order follows the first, the second stops the route (M7). */
  refunds?: number;
  /** W2 outgoing transactions before the current exchange out; a sweep found after a reload counts only past these. */
  outgoingBefore?: number;
  done: boolean;
}

export interface SignedOrder {
  order: OrderMessage;
  signature: Hex;
  /** What this order does, in the user's words. */
  meaning: string;
  destinationId: string | null;
}

export interface EscrowPlan {
  chainId: number;
  escrow: Hex;
  routeId: Hex;
  receiver: Hex;
  orders: SignedOrder[];
  /** Relayer accepted the bundle. */
  submitted: boolean;
  /** Per order index: executed on chain (read from the escrow's bitmap). */
  executed: Record<number, string | true>;
  /** First block not yet read for this route's `Executed` logs (set when the relayer took the bundle). */
  scanFrom?: number;
}

/** Leg A as the planner picked it at signing . */
export interface LegAPlan {
  kind: "direct" | "hop";
  /** The exchange that pays Monero to W1. */
  provider: string;
  /** Wei the source sends per piece; one piece for a direct leg. */
  pieces: string[];
  /** Hop only: the chain the hop wallets hold ETH on, and the provider that carries the ETH there. */
  hopChain: number | null;
  hopProvider: string | null;
  /** Hop only: wei each hop wallet keeps back for its forward's gas. */
  forwardWei: string;
}

export interface RoutePlan {
  legA: LegAPlan;
  /** ETH the destinations were quoted to get, in wei, and the route's cost against ETH in, in basis points. */
  outWei: string;
  costBps: number;
}

/**
 * One piece of a leg A hop: the hop order carries ETH from the source chain to hop wallet `j` on the hop
 * chain; that wallet then forwards what it received, less the forward's gas, to the exchange order `x` that pays W1.
 */
export interface HopPiece {
  j: number;
  /** Hop wallet j on the hop chain (key "HOPA"). */
  wallet: Hex;
  /** Wei the source sends for this piece. */
  amountIn: string;
  order: ExchangeLeg | null;
  pending?: PendingOrder | null;
  /** The page's deposit from the source wallet to the hop order. */
  depositTx: Hex | null;
  /** The hop provider reports a deposit to this order that the page did not send (another wallet; the mainnet trial 2026-12-15). */
  depositSeen?: boolean;
  /** Wei hop wallet j held when the exchange order was opened. */
  received: string | null;
  x: ExchangeLeg | null;
  xPending?: PendingOrder | null;
  /** The signed forward, kept before it is broadcast so a reload sends the same transaction again, never a second. */
  forwardRaw: Hex | null;
  forwardTx: Hex | null;
  forwarded: boolean;
}

export interface StepLog {
  t: number;
  state: RouteState;
  msg: string;
}

export interface AppRoute {
  id: string;
  index: number;
  createdAt: number;
  state: RouteState;
  draft: RouteDraft;
  /** The wallet that funds leg A and receives a leg A refund. */
  source: { chainId: number; address: Hex; asset: string; amountWei: string };
  signer: Hex;
  salt: Hex;
  monero: Partial<Record<MoneroLabel, string>>;
  network: "mainnet" | "stagenet";
  restoreHeight: number;
  required: number;
  /** Absent on older records: those use ChangeNOW for both legs. */
  plan?: RoutePlan;
  /** Leg A through the hop: one entry per piece. */
  hop?: HopPiece[];
  legA: (ExchangeLeg & { depositTx: Hex | null }) | null;
  w1: { confirmations: number; balance: string; splitAt: number | null; splitHash: string | null; splitFee: string | null };
  w2: W2Plan[];
  escrows: EscrowPlan[];
  log: StepLog[];
  nextAt: number | null;
  error: string | null;
  /** Bumped by every write (merge.ts). */
  rev?: number;
  legAPending?: PendingOrder | null;
  /** Set when an APP-5 check failed: the route stops here, opens no new order and says why (M4). */
  halted?: string | null;
  /** Host B reported leg A refunded while W1 showed nothing yet: waits for W1 or the user's word (M7). */
  refundReported?: number | null;
}
