/**
 * Route planner ( and 4.4). Pure functions, so the rules can be tested without a browser:
 * which W2 pays which destination, the split amounts, the random delays, and the EIP-712 orders of the
 * destinations that end in the escrow (scheduled payouts and stock buys), with the final sweep after every other order.
 */
import type { Destination, RouteDraft } from "../data/types";
import type { OrderMessage } from "@/engine/protocol";
import type { Hex, W2Label } from "./types";

const W2_LABELS: W2Label[] = ["W2a", "W2b", "W2c", "W2d"];

export const ZERO: Hex = "0x0000000000000000000000000000000000000000";
export const MAX_UINT = (2n ** 256n - 1n).toString();
export const KIND = { SEND: 0, SWAP_STOCK: 1, SWEEP: 2, RESCUE: 3 } as const;
/** Relayer fee caps: at most 1% of each release, and never above 0.001 ETH an order on any chain. */
export const MAX_RELAYER_FEE_BPS = 100;
export const MAX_RELAYER_FEE_WEI = 10n ** 15n;
/** Our fee, a markup inside leg A's rate. */
export const MARKUP_BPS = 50;
/** Slippage every stock order carries; the contract caps it at 1,000 (ST-7). */
export const STOCK_SLIPPAGE_BPS = 300;
/**
 * The largest stock buy one order may carry: 0.5 ETH, about $740 at 2026-12-15 prices,
 * far below the $4k to $7k at which dust ticks on the thinnest honest pool (AAPL, v3 0.05 %) could push a quote past
 * the venue's gas cap. A larger stock payout uses more releases. Raised once the relayer compares the venue's pick with
 * an uncapped quote and holds stock swaps after a block gap.
 */
export const MAX_STOCK_ORDER_WEI = 5n * 10n ** 17n;
/** Part of the expected payout a scheduled destination signs for; the final sweep returns the rest. */
export const SCHEDULE_COVER_BPS = 9000;
const DAY = 86_400;
/** Piconero kept in W1 for the split's fee (one input, up to five outputs; about 0.00004 measured in the early browser spike). */
export const SPLIT_RESERVE = 200_000_000n;
/** Piconero one W2 sweep to the exchange costs, rounded up from about 0.00003 measured in stage L. */
export const SWEEP_FEE = 40_000_000n;

/**
 * Least ETH a route takes (owner, 2026-12-16: small amounts stay open, 0.1 ETH was too high). The exchanges' minimums
 * set the floor: ChangeNOW takes 0.0052 ETH on leg A, and one W2 must clear 0.015 XMR (w2Floor of its 0.0117 XMR
 * minimum, with room), which 0.0075 ETH reached on 2026-12-16; 0.01 ETH keeps room for those minimums to move. Small
 * routes cost more, and the review shows it before signing: a round trip with one W2 cost 41.3 % at 0.01 ETH, 9.9 % at
 * 0.05, 5.9 % at 0.1, 2.9 % at 0.5 (live quotes 2026-12-16). Signing still refuses an amount the exchanges do not take.
 */
export const MIN_ROUTE_WEI = 10_000_000_000_000_000n;

/** What each W2 past the first adds in exchange fees: one more fixed fee on an exchange out, about 0.0015 ETH on
 * Robinhood Chain (measured 2026-12-16 from 0.04 to 2 XMR). */
export const EXTRA_W2_WEI = 1_500_000_000_000_000n;

/**
 * The largest split whose extra exchange fees stay within 1 % of the amount: 1 under 0.15 ETH, 2 from 0.15, 3 from
 * 0.3, 4 from 0.45. A smaller amount is split into one W2 whatever the builder asked for.
 */
export function maxSplit(amountWei: bigint): 1 | 2 | 3 | 4 {
  const n = 1n + amountWei / 100n / EXTRA_W2_WEI;
  return Number(n > 4n ? 4n : n) as 1 | 2 | 3 | 4;
}

/** The ETH amount from which a split of `n` opens, for the builder's hint. */
export function splitOpensAt(n: number): bigint {
  return BigInt(Math.max(0, n - 1)) * EXTRA_W2_WEI * 100n;
}

export type Rand = () => number;

/** Payouts a recurring schedule may have: daily 2 to 30, weekly 2 to 4. The builder starts at the most. */
export const PAYOUT_RANGE = { day: [2, 30], week: [2, 4] } as const;

/** The number of payouts a recurring schedule signs, clamped to its range; no count means the most. */
export function payoutCount(every: "day" | "week", count: number | null | undefined): number {
  const [lo, hi] = PAYOUT_RANGE[every];
  return Math.min(hi, Math.max(lo, Math.floor(count ?? hi)));
}

// ---------- W2 assignment ----------

export interface Assignment {
  label: W2Label;
  destinationId: string;
  chainId: number;
}

/** Every destination gets at least one W2; extra W2 wallets go to the largest shares. Up to four in all. */
export function assignW2(draft: Pick<RouteDraft, "destinations" | "split">): Assignment[] {
  const dests = draft.destinations;
  if (dests.length === 0) throw new Error("Add a destination.");
  const k = Math.max(draft.split, dests.length);
  if (k > 4) throw new Error("A route pays up to four destinations.");
  const count = new Map(dests.map((d) => [d.id, 1]));
  for (let extra = k - dests.length; extra > 0; extra--) {
    const best = [...dests].sort((a, b) => b.share / count.get(b.id)! - a.share / count.get(a.id)!)[0];
    count.set(best.id, count.get(best.id)! + 1);
  }
  const out: Assignment[] = [];
  let i = 0;
  for (const d of dests) for (let n = 0; n < count.get(d.id)!; n++) out.push({ label: W2_LABELS[i++], destinationId: d.id, chainId: d.chainId });
  return out;
}

export function checkShares(dests: Destination[]) {
  const sum = dests.reduce((s, d) => s + d.share, 0);
  if (sum !== 100) throw new Error("Shares must add up to 100%.");
  if (dests.some((d) => d.share <= 0)) throw new Error("Each destination needs a share above 0%.");
}

// ---------- split amounts ----------

export function roundDownSig(v: bigint, sig = 2): bigint {
  const s = v.toString();
  if (s.length <= sig) return v;
  const p = 10n ** BigInt(s.length - sig);
  return (v / p) * p;
}

export function roundUpSig(v: bigint, sig = 2): bigint {
  const d = roundDownSig(v, sig);
  return d === v ? v : d + 10n ** BigInt(v.toString().length - sig);
}

/**
 * The least piconero a W2 gets when its exchange out names a minimum `minPico`: 10 % above it, plus the sweep fee the
 * W2 pays to reach the exchange, rounded up to 2 significant digits so the split's own rounding never takes it below.
 */
export function w2Floor(minPico: bigint): bigint {
  return minPico > 0n ? roundUpSig((minPico * 11n) / 10n + SWEEP_FEE) : 0n;
}

/**
 * Exact piconero per W2 out of W1's spendable balance. `reserve` stays in W1 for the split fee. Each part is a
 * destination's share, divided over its W2 wallets with random weights, rounded down to 2 significant digits so no
 * output carries the input's digits. With more than one W2, no output is within 1% of the input minus fees.
 */
export function splitAmounts(spendable: bigint, assignment: Assignment[], dests: Destination[], reserve: bigint, rand: Rand, floors?: Map<string, bigint>): Map<W2Label, bigint> {
  const budget = spendable - reserve;
  if (budget <= 0n) throw new Error("W1 holds too little to split after the fee.");
  const out = new Map<W2Label, bigint>();
  for (const d of dests) {
    const mine = assignment.filter((a) => a.destinationId === d.id);
    const part = (budget * BigInt(Math.round(d.share * 100))) / 10_000n;
    const w = mine.map(() => 0.6 + rand() * 0.8);
    const sum = w.reduce((a, b) => a + b, 0);
    const share = (v: bigint, i: number) => (v * BigInt(Math.floor((w[i] / sum) * 1e6))) / 1_000_000n;
    // Each W2 exchanges on its own, so each part keeps above its exchange's minimum (w2Floor) and only the rest is
    // shared at random. mainnet route 2: a random 0.011 / 0.014 XMR split left W2a under ChangeNOW's 0.0117 minimum.
    const floor = floors?.get(d.id) ?? 0n;
    const k = BigInt(mine.length);
    if (floor > 0n && part >= floor * k) mine.forEach((a, i) => out.set(a.label, roundDownSig(floor + share(part - floor * k, i))));
    else if (floor > 0n) mine.forEach((a) => out.set(a.label, roundDownSig(part / k)));
    else mine.forEach((a, i) => out.set(a.label, roundDownSig(share(part, i))));
  }
  for (const [l, v] of out) if (v <= 0n) throw new Error(`The part for ${l} rounds to zero. Send a larger amount.`);
  if (assignment.length > 1) for (const v of out.values()) if (v * 100n >= budget * 99n) throw new Error("One payout would carry almost the whole route. Adjust the shares.");
  return out;
}

/**
 * Least piconero a destination's W2 wallets deposit at the leg B exchanges, so orders signed against its quote can always
 * run: W1's balance minus the split reserve, the destination's share, the worst case of the 2-digit rounding of each W2
 * part (a part keeps more than 10/11 of itself; 0.909 also covers the weight's 1e-6 floor), one sweep fee per W2.
 * Zero or less means the amount is too small for an escrow payout.
 */
export function xmrAtLegB(xmr: bigint, share: number, w2Count: number): bigint {
  const part = ((xmr - SPLIT_RESERVE) * BigInt(Math.round(share * 100))) / 10_000n;
  return (part * 909n) / 1000n - BigInt(w2Count) * SWEEP_FEE;
}

/**
 * Piconero a destination's W2 wallets carry before the 2-digit rounding: what the order review quotes as reaching the
 * destination (route cost). The rounding keeps a remainder in W1, which the recovery screen brings back; it is not
 * spent, so it is not part of the cost. Escrow orders still use the floor of `xmrAtLegB`.
 */
export function xmrNominalAtLegB(xmr: bigint, share: number, w2Count: number): bigint {
  return ((xmr - SPLIT_RESERVE) * BigInt(Math.round(share * 100))) / 10_000n - BigInt(w2Count) * SWEEP_FEE;
}

// ---------- delays (random delay before the split and before each leg B) ----------

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Random wait before the split and before each exchange out, in ms, per timing choice (eta.ts adds the fixed steps). */
export const BANDS: Record<RouteDraft["delay"], { split: [number, number]; legB: [number, number] }> = {
  under1h: { split: [0.5 * MIN, 4 * MIN], legB: [0.5 * MIN, 4 * MIN] },
  "1to6h": { split: [20 * MIN, 90 * MIN], legB: [20 * MIN, 120 * MIN] },
  "6to24h": { split: [2 * HOUR, 8 * HOUR], legB: [2 * HOUR, 10 * HOUR] },
  over24h: { split: [10 * HOUR, 20 * HOUR], legB: [10 * HOUR, 24 * HOUR] },
};

const between = ([a, b]: [number, number], rand: Rand) => Math.round(a + rand() * (b - a));

export function splitDelay(band: RouteDraft["delay"], rand: Rand): number {
  return between(BANDS[band].split, rand);
}

/** Delay of each W2's leg B. With "spread", the W2 wallets start at least 6 h apart from the first. */
export function legBDelay(band: RouteDraft["delay"], spread: boolean, position: number, rand: Rand): number {
  const d = between(BANDS[band].legB, rand);
  return spread ? d + position * (6 * HOUR + between([5 * MIN, 60 * MIN], rand)) : d;
}

// ---------- escrow orders ----------

export interface ChainTokens {
  relayerFeeWei: bigint;
  /** The fee a stock-buy order carries instead of relayerFeeWei (the relayer's stock floor); absent means the same. */
  stockFeeWei?: bigint;
  stockAddress(symbol: string): Hex | null;
}

export interface PlannedOrder {
  order: OrderMessage;
  meaning: string;
  destinationId: string | null;
}

/** True when a destination's payout ends in the escrow and runs as signed orders (scheduled and stock). */
export function viaEscrow(d: Destination): boolean {
  return d.kind === "stock" || d.schedule.kind !== "now";
}

/**
 * The final SWEEP's recipient on one escrow chain: the user's fallback, or else the first escrow
 * destination on that chain. Never the source address by default: a sweep there links source and destination.
 */
export function fallbackFor(userFallback: string, chainDests: Destination[]): Hex {
  if (userFallback) return userFallback as Hex;
  if (!chainDests.length) throw new Error("No escrow destination on this chain.");
  return chainDests[0].address as Hex;
}

function releases(d: Destination, signedAt: number): number[] {
  const s = d.schedule;
  if (d.kind === "stock" && s.kind === "now") return [signedAt];
  if (s.kind === "once") return [s.startsAt ?? signedAt + DAY];
  if (s.kind === "recurring") {
    const every = s.every === "day" ? "day" : "week";
    const step = every === "day" ? DAY : 7 * DAY;
    const first = s.startsAt ?? signedAt + step;
    return Array.from({ length: payoutCount(every, s.count) }, (_, i) => first + i * step);
  }
  return [];
}

/**
 * Orders for the destinations on one chain that pay through the escrow. `expectedWei` is the ETH the route's legs B
 * are quoted to pay into the Receiver for each destination. Each release signs an exact amount (never the whole
 * balance), together `SCHEDULE_COVER_BPS` of the expected payout; the final SWEEP sends what is left to the fallback
 * address, no earlier than one second after every other order has expired.
 */
export function planOrders(a: {
  salt: Hex;
  firstIndex: number;
  dests: Destination[];
  expectedWei: Map<string, bigint>;
  tokens: ChainTokens;
  fallback: Hex;
  signedAt: number;
}): PlannedOrder[] {
  const out: PlannedOrder[] = [];
  let index = a.firstIndex;
  const fee = a.tokens.relayerFeeWei;
  const stockFee = a.tokens.stockFeeWei ?? fee;
  for (const f of [fee, stockFee]) {
    if (f < 0n || f > MAX_RELAYER_FEE_WEI) throw new Error("This network lists an order fee above 0.001 ETH. Nothing was signed.");
  }
  for (const d of a.dests) {
    const times = releases(d, a.signedAt);
    const fee = d.kind === "stock" ? stockFee : a.tokens.relayerFeeWei;
    const expected = a.expectedWei.get(d.id) ?? 0n;
    const each = roundDownSig((expected * BigInt(SCHEDULE_COVER_BPS)) / 10_000n / BigInt(times.length) - fee, 3);
    if (each <= 0n) throw new Error("The scheduled part is too small for its releases. Send more or use fewer releases.");
    if (fee * 10_000n > each * BigInt(MAX_RELAYER_FEE_BPS)) throw new Error("The order fee would take more than 1% of each release. Send more or use fewer releases.");
    if (d.kind === "stock" && each > MAX_STOCK_ORDER_WEI) {
      const need = (each * BigInt(times.length) + MAX_STOCK_ORDER_WEI - 1n) / MAX_STOCK_ORDER_WEI;
      throw new Error(`Each ${d.asset} buy can carry up to 0.5 Ethereum. Split this payout into ${need} or more releases.`);
    }
    const stock = d.kind === "stock" ? a.tokens.stockAddress(d.asset) : null;
    if (d.kind === "stock" && !stock) throw new Error(`${d.asset} is not served on this network.`);
    times.forEach((t, i) => {
      const expiry = t + (d.kind === "stock" && d.schedule.kind === "now" ? 7 : 4) * DAY;
      out.push({
        destinationId: d.id,
        meaning: `${d.kind === "stock" ? `Buy ${d.asset}` : "Pay"} ${times.length > 1 ? `${i + 1} of ${times.length}` : "once"}`,
        order: {
          salt: a.salt,
          index: index++,
          kind: d.kind === "stock" ? KIND.SWAP_STOCK : KIND.SEND,
          token: ZERO,
          recipient: d.address as Hex,
          amount: each.toString(),
          tokenOut: stock ?? ZERO,
          maxSlippageBps: d.kind === "stock" ? STOCK_SLIPPAGE_BPS : 0,
          minOut: "0",
          notBefore: String(t),
          expiry: String(expiry),
          relayerFee: fee.toString(),
        },
      });
    });
  }
  if (out.length === 0) return out;
  if (out.length > 200) throw new Error("Too many releases for one route.");
  const last = out.reduce((m, o) => (BigInt(o.order.expiry) > m ? BigInt(o.order.expiry) : m), 0n);
  out.push({
    destinationId: null,
    meaning: "Final sweep of any remainder to your fallback address",
    order: {
      salt: a.salt,
      index: index++,
      kind: KIND.SWEEP,
      token: ZERO,
      recipient: a.fallback,
      amount: MAX_UINT,
      tokenOut: ZERO,
      maxSlippageBps: 0,
      minOut: "0",
      notBefore: String(last + 1n),
      expiry: String(last + 1n + BigInt(30 * DAY)),
      relayerFee: fee.toString(),
    },
  });
  return out;
}

/** RESCUE orders take indices from the top of the bitmap, so they never collide with planned orders. */
export function rescueIndex(used: Set<number>, signed: Iterable<number> = []): number {
  // Indices signed on this route but not run yet are taken too (L2): a second rescue never voids the first.
  const taken = new Set([...used, ...signed]);
  for (let i = 255; i >= 200; i--) if (!taken.has(i)) return i;
  throw new Error("No rescue index left on this route.");
}
