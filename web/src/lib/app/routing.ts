/**
 * Best quote per leg . For one exchange leg the planner asks every adapter for the direct pair and,
 * on leg A from a chain that takes the hop (Robinhood Chain), every adapter on the hop chain behind the hop provider,
 * in pieces of at most `maxPieceUsd`. It keeps the option that delivers the most within every step's limits. No fixed
 * rule by size: the cheapest provider changes with the size.
 *
 * The hop is leg A only in v1: the user pays the hop provider on the source chain, it pays a
 * route-derived hop wallet on the hop chain (key "HOPA"), and that wallet forwards what it received, less the forward's
 * gas, to the exchange. Leg B pays out directly on the destination chain ("HOPB" is reserved).
 *
 * Leg A ("in") is ETH on a chain to XMR; leg B ("out") is XMR to ETH on a chain. Assets use the exchange codes "xmr"
 * and "eth@<chainId>". Amounts are in the smallest unit (wei, piconero). Pure: quotes come from the caller.
 */
export interface LegQuote {
  amountOut: bigint;
  min: bigint;
  /** 0 when the provider names no maximum. */
  max: bigint;
}

/** One quote; null when the provider does not serve the pair or the amount (below its minimum, no liquidity). */
export type QuoteFn = (provider: string, from: string, to: string, amount: bigint) => Promise<LegQuote | null>;

export interface HopRule {
  /** The hop provider (1Click). */
  provider: string;
  /** Chains whose legs may go through the hop, and the chain the hop reaches. */
  chains: number[];
  via: number;
  /** Largest piece one hop order carries, in dollars (measured: $10,000 passes both ways, $15,000 does not). */
  maxPieceUsd: number;
}

export const HOP: HopRule = { provider: "oneclick", chains: [4663], via: 42161, maxPieceUsd: 10_000 };

export interface LegRequest {
  dir: "in" | "out";
  chainId: number;
  amountIn: bigint;
  /** Dollar value of amountIn, which sets the hop's piece count; null: the hop is tried in one piece. */
  usdIn: number | null;
  providers: string[];
  hop?: HopRule | null;
  /** Gas the hop wallet spends to forward one piece to the exchange, in wei on the hop chain; default 0. */
  hopForwardWei?: bigint;
}

export interface Step {
  provider: string;
  from: string;
  to: string;
  amountIn: bigint;
  amountOut: bigint;
}

export interface LegOption {
  kind: "direct" | "hop";
  /** The exchange provider on the Monero side. */
  provider: string;
  /** Steps of each piece, in order; a direct leg is one piece of one step. */
  pieces: Step[][];
  delivered: bigint;
}

const eth = (chainId: number) => `eth@${chainId}`;

const within = (q: LegQuote, amount: bigint) => amount > 0n && q.amountOut > 0n && amount >= q.min && (q.max === 0n || amount <= q.max);

/** amountIn in `n` pieces: equal parts, the last one takes the remainder. */
export function splitPieces(amountIn: bigint, n: number): bigint[] {
  const k = BigInt(n);
  const base = amountIn / k;
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? amountIn - base * (k - 1n) : base));
}

/** How many hop pieces a leg of `usd` dollars needs. */
export function pieceCount(usd: number | null, maxPieceUsd: number): number {
  if (usd === null || !Number.isFinite(usd) || usd <= 0) return 1;
  return Math.max(1, Math.ceil(usd / maxPieceUsd));
}

/** Every option that a quote supports within its limits. Each distinct quote is asked once. */
export async function legOptions(req: LegRequest, quote: QuoteFn): Promise<LegOption[]> {
  const memo = new Map<string, Promise<LegQuote | null>>();
  const ask = (provider: string, from: string, to: string, amount: bigint) => {
    const key = `${provider}|${from}|${to}|${amount}`;
    if (!memo.has(key)) memo.set(key, quote(provider, from, to, amount).catch(() => null));
    return memo.get(key)!;
  };
  const step = async (provider: string, from: string, to: string, amount: bigint): Promise<Step | null> => {
    const q = await ask(provider, from, to, amount);
    return q && within(q, amount) ? { provider, from, to, amountIn: amount, amountOut: q.amountOut } : null;
  };
  const [src, dst] = req.dir === "in" ? [eth(req.chainId), "xmr"] : ["xmr", eth(req.chainId)];

  const direct = req.providers.map(async (p): Promise<LegOption | null> => {
    const s = await step(p, src, dst, req.amountIn);
    return s ? { kind: "direct", provider: p, pieces: [[s]], delivered: s.amountOut } : null;
  });

  const hop = req.dir === "in" && req.hop && req.hop.chains.includes(req.chainId) ? req.hop : null;
  const forward = req.hopForwardWei ?? 0n;
  const viaHop = !hop
    ? []
    : req.providers.map(async (p): Promise<LegOption | null> => {
        const parts = splitPieces(req.amountIn, pieceCount(req.usdIn, hop.maxPieceUsd));
        const pieces: Step[][] = [];
        for (const part of parts) {
          const h = await step(hop.provider, eth(req.chainId), eth(hop.via), part);
          // The exchange order is for what the hop wallet received less the forward's gas.
          const x = h && h.amountOut > forward ? await step(p, eth(hop.via), "xmr", orderAmount(h.amountOut - forward)) : null;
          if (!h || !x) return null;
          pieces.push([h, x]);
        }
        return { kind: "hop", provider: p, pieces, delivered: pieces.reduce((s, pc) => s + pc[pc.length - 1].amountOut, 0n) };
      });

  return (await Promise.all([...direct, ...viaHop])).filter((o): o is LegOption => o !== null);
}

/** The option that delivers the most; on a tie, a direct leg, then fewer pieces, then the earlier provider. */
export function bestOption(options: LegOption[], providers: string[]): LegOption | null {
  const rank = (o: LegOption) => providers.indexOf(o.provider);
  return (
    [...options].sort((a, b) => {
      if (a.delivered !== b.delivered) return a.delivered > b.delivered ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === "direct" ? -1 : 1;
      if (a.pieces.length !== b.pieces.length) return a.pieces.length - b.pieces.length;
      return rank(a) - rank(b);
    })[0] ?? null
  );
}

/** The lowest minimum and the highest maximum among the direct quotes (max 0: one names no maximum), for the message
 * when no option fits; null when no provider quoted the pair at all. */
export interface LegBounds {
  min: bigint;
  max: bigint;
}

export async function planLeg(req: LegRequest, quote: QuoteFn): Promise<{ best: LegOption | null; options: LegOption[]; bounds: LegBounds | null }> {
  const [src, dst] = req.dir === "in" ? [eth(req.chainId), "xmr"] : ["xmr", eth(req.chainId)];
  const direct: LegQuote[] = [];
  const options = await legOptions(req, async (p, from, to, amount) => {
    const q = await quote(p, from, to, amount);
    if (q && from === src && to === dst && amount === req.amountIn) direct.push(q);
    return q;
  });
  const bounds = direct.length
    ? {
        min: direct.reduce((m, q) => (q.min < m ? q.min : m), direct[0].min),
        max: direct.some((q) => q.max === 0n) ? 0n : direct.reduce((m, q) => (q.max > m ? q.max : m), 0n),
      }
    : null;
  return { best: bestOption(options, req.providers), options, bounds };
}

/**
 * An exchange order opened from a hop wallet asks for a whole number of 10^10 wei (8 decimals of ETH). ChangeNOW and
 * Exolix carry amounts as JSON numbers, exact to 15 significant digits only, so a longer amount would read back
 * different on host B and APP-5 would stop the route (2026-12-14). The wei left over stay in the hop wallet and go
 * back with the recovery sweep.
 */
export const ORDER_WEI_STEP = 10n ** 10n;
export function orderAmount(wei: bigint): bigint {
  return wei > 0n ? (wei / ORDER_WEI_STEP) * ORDER_WEI_STEP : 0n;
}

/** Gas a hop wallet sets aside to forward one piece: a plain transfer (21,000 gas) at twice the hop chain's gas price. */
export function forwardWei(gasPriceWei: bigint): bigint {
  return 21_000n * gasPriceWei * 2n;
}

/**
 * The forward from a hop wallet holding `balanceWei`: everything but the gas set aside goes to the exchange order, so
 * the order is opened for exactly `value`. Null when the balance does not cover the gas.
 */
export function forwardPlan(balanceWei: bigint, gasPriceWei: bigint): { value: bigint; gas: bigint; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | null {
  const reserve = forwardWei(gasPriceWei);
  if (balanceWei <= reserve) return null;
  return { value: balanceWei - reserve, gas: 21_000n, maxFeePerGas: gasPriceWei * 2n, maxPriorityFeePerGas: 0n };
}

/**
 * Fees for a send from the user's own wallet (the leg A deposit, an order submitted by hand): twice the chain's gas
 * price with no tip, as `forwardPlan` sets them, and the estimate plus a fifth for an L1 part that moves before
 * inclusion. Without fee fields the wallet picks its own cap (MetaMask on Robinhood Chain: about 3.9 gwei against a
 * 0.02 gwei price, the mainnet trial 2026-12-15) and refuses a balance that holds the deposit plus the real gas. `shortWei` is what
 * the balance lacks for the value plus the most the gas can cost, 0 when it is enough.
 */
export function walletSendFees(gasPriceWei: bigint, gasEstimate: bigint, valueWei: bigint, balanceWei: bigint): { gas: bigint; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint; shortWei: bigint } {
  const gas = (gasEstimate * 6n) / 5n;
  const maxFeePerGas = gasPriceWei * 2n;
  const needWei = valueWei + gas * maxFeePerGas;
  return { gas, maxFeePerGas, maxPriorityFeePerGas: 0n, shortWei: balanceWei >= needWei ? 0n : needWei - balanceWei };
}

/**
 * The forward's gas and fee from what the hop wallet received and the order it pays: the gas is the hop chain's
 * estimate plus a fifth, never below 21,000 (Arbitrum adds its L1 data part: 21,620 for a plain transfer in the mainnet trial
 * route 2, 2026-12-15, and a 21,000 limit was refused as "intrinsic gas too low"), and the fee per gas is what the
 * wallet holds above the order's deposit, spread over that gas. Null while that fee is under the chain's gas price
 * (the forward waits and is tried again).
 */
export function hopForwardFee(receivedWei: bigint, depositWei: bigint, gasEstimate: bigint, gasPriceWei: bigint): { gas: bigint; maxFeePerGas: bigint } | null {
  const est = (gasEstimate * 6n) / 5n;
  const gas = est > 21_000n ? est : 21_000n;
  if (receivedWei <= depositWei) return null;
  const maxFeePerGas = (receivedWei - depositWei) / gas;
  return maxFeePerGas >= gasPriceWei ? { gas, maxFeePerGas } : null;
}

/** Leg A through the hop is paid once every piece was forwarded and W1 has seen one incoming per piece. */
export function hopPaid(pieces: { forwarded: boolean }[], w1Incoming: number): boolean {
  return pieces.length > 0 && pieces.every((p) => p.forwarded) && w1Incoming >= pieces.length;
}

/** What a whole route costs the user: ETH in less the ETH expected at the destinations, and that as a share of ETH in. */
export function routeCost(ethInWei: bigint, ethOutWei: bigint): { wei: bigint; bps: number } {
  const wei = ethInWei - ethOutWei;
  return { wei, bps: ethInWei > 0n ? Number((wei * 10_000n) / ethInWei) : 0 };
}
