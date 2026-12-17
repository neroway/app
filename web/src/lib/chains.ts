import { defineChain } from "viem";
import { arbitrum, arbitrumSepolia, base, baseSepolia } from "viem/chains";

export type ChainId = number;

/** Public RPC per chain, for the chain definitions a wallet is given. Reads go to the RPC the runtime config lists. */
export const RPC: Record<number, string> = {
  4663: "https://rpc.mainnet.chain.robinhood.com",
  42161: "https://arb1.arbitrum.io/rpc",
  8453: "https://mainnet.base.org",
};

export const robinhoodChain = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC[4663]] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" } },
});

/** Robinhood Chain's development network, used only where a host's runtime config serves it. */
export const robinhoodDev = defineChain({
  id: 46630,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.testnet.chain.robinhood.com"] } },
});

export const CHAINS = [robinhoodChain, arbitrum, base] as const;
export const ALL_CHAINS = [robinhoodChain, arbitrum, base, robinhoodDev, arbitrumSepolia, baseSepolia] as const;

export const CHAIN_NAME: Record<number, string> = {
  4663: "Robinhood Chain",
  42161: "Arbitrum",
  8453: "Base",
  46630: "Robinhood Chain",
  421614: "Arbitrum",
  84532: "Base",
};

/** Read routes the route app sets from its runtime config (same-origin proxies on a development host). */
export const RPC_OVERRIDE = new Map<number, string>();

export function rpcOf(chainId: number): string {
  const o = RPC_OVERRIDE.get(chainId);
  if (o) return o.startsWith("/") && typeof location !== "undefined" ? location.origin + o : o;
  const r = RPC[chainId];
  if (!r) throw new Error(`no RPC for chain ${chainId}`);
  return r;
}
