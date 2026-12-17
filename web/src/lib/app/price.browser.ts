/** The ETH/USD read for price.ts, through the RPC this host lists. */
import { decodeFunctionResult, encodeFunctionData, parseAbi, zeroAddress } from "viem";
import { rpcCall, type RuntimeConfig } from "../runtime";
import { PriceUnavailable, priceOf } from "./price";
import type { Hex } from "./types";

const REGISTRY = parseAbi(["function feedOf(address token) view returns (address aggregator, uint32 maxAge)"]);
const AGGREGATOR = parseAbi([
  "function decimals() view returns (uint8)",
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

async function call<T>(chainId: number, to: Hex, abi: typeof REGISTRY | typeof AGGREGATOR, functionName: string, args: readonly unknown[] = []): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = encodeFunctionData({ abi, functionName, args } as any);
  const out = (await rpcCall(chainId, "eth_call", [{ to, data }, "latest"])) as Hex;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return decodeFunctionResult({ abi, functionName, data: out } as any) as T;
}

/** ETH in dollars from the first listed chain with a FeedRegistry; null when no price is available here. */
export async function ethUsd(cfg: RuntimeConfig, nowS = Math.floor(Date.now() / 1000)): Promise<number | null> {
  const ch = cfg.chains.find((c) => c.feedRegistry);
  if (!ch?.feedRegistry) return null;
  try {
    const [aggregator] = await call<readonly [Hex, number]>(ch.id, ch.feedRegistry, REGISTRY, "feedOf", [zeroAddress]);
    if (/^0x0{40}$/i.test(aggregator)) return null;
    const decimals = await call<number>(ch.id, aggregator, AGGREGATOR, "decimals");
    const round = await call<readonly [bigint, bigint, bigint, bigint, bigint]>(ch.id, aggregator, AGGREGATOR, "latestRoundData");
    return priceOf(round[1], Number(decimals), round[3], nowS);
  } catch {
    throw new PriceUnavailable();
  }
}
