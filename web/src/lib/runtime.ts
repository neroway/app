/**
 * Runtime configuration, read from /runtime/neroway.json on the host that serves the page. The live site's file keeps
 * the route app off and lists the chains the landing snapshot reads, with their public RPCs; a development host serves
 * its own file with its chains, contracts, Monero node, exchange and relayer endpoints. One build serves both, so a
 * development setting never ships inside the bundle.
 */
import { RPC_OVERRIDE, rpcOf } from "./chains";
import type { HopRule } from "./app/routing";

export type Hex = `0x${string}`;

export interface AppToken {
  symbol: string;
  name: string;
  address: Hex | null; // null = the chain's native ETH
  decimals: number;
  kind: "native" | "stable" | "stock" | "token";
}

export interface AppChain {
  id: number;
  name: string;
  /** Same-origin path or URL the page reads the chain through. */
  rpc: string;
  explorer: string | null;
  escrow: Hex | null;
  stockVenue: Hex | null;
  feedRegistry: Hex | null;
  buybackVault: Hex | null;
  /** Block the contracts were deployed at; event reads start here. */
  fromBlock: number;
  /** Fee each signed order pays its submitter, in wei of the order's token (ETH orders). */
  relayerFeeWei: string;
  /** Fee a stock-buy order pays instead (it costs about five sends in gas); absent means relayerFeeWei. */
  stockFeeWei?: string;
  tokens: AppToken[];
}

export interface RuntimeConfig {
  routeApp: boolean;
  /** Which network set the host serves; labels read the same on every profile (no network badge). */
  profile: "mainnet" | "development";
  chains: AppChain[];
  monero: {
    network: "mainnet" | "stagenet";
    /** Node the wallet workers talk to: "self" for this origin (proxied), or a URL that sends CORS headers. */
    node: string;
    confirmations: number;
    confirmationsHigh: number;
    highUsd: number;
  };
  /**
   * Exchange proxy hosts A and B, the adapters they serve in tie order (none named: ChangeNOW),
   * and the leg A hop for chains whose direct quotes cost more (null: no hop).
   */
  exchange: { a: string; b: string; providers?: string[]; hop?: HopRule | null } | null;
  relayer: string | null;
}

const OFF: RuntimeConfig = {
  routeApp: false,
  profile: "mainnet",
  chains: [],
  monero: { network: "mainnet", node: "self", confirmations: 10, confirmationsHigh: 20, highUsd: 5000 },
  exchange: null,
  relayer: null,
};

let cached: Promise<RuntimeConfig> | null = null;

export function runtimeConfig(): Promise<RuntimeConfig> {
  cached ??= fetch("/runtime/neroway.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((c: Partial<RuntimeConfig>) => ({ ...OFF, ...c, monero: { ...OFF.monero, ...(c.monero ?? {}) } }))
    .catch(() => OFF)
    .then((c) => {
      // Chain reads go to the RPC this host lists for each chain, before any read is sent. The landing snapshot reads
      // these chains too, with the route app on or off.
      for (const ch of c.chains) RPC_OVERRIDE.set(ch.id, ch.rpc);
      return c;
    });
  return cached;
}

let rpcId = 1;
/** One JSON-RPC call to a chain, after the host's runtime config has said which RPC serves it. */
export async function rpcCall(chainId: number, method: string, params?: unknown): Promise<unknown> {
  await runtimeConfig();
  const r = await fetch(rpcOf(chainId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params: params ?? [] }),
  });
  const j = await r.json();
  if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
  return j.result;
}

export function moneroNode(c: RuntimeConfig): string {
  return c.monero.node === "self" ? location.origin : c.monero.node;
}

export function chainOf(c: RuntimeConfig, id: number): AppChain {
  const ch = c.chains.find((x) => x.id === id);
  if (!ch) throw new Error(`chain ${id} is not served here`);
  return ch;
}

export function chainLabel(c: RuntimeConfig, id: number): string {
  const ch = c.chains.find((x) => x.id === id);
  if (!ch) return String(id);
  return ch.name;
}

/** Monero chain height, read through the node (get_block_count), for a new wallet's restore height. */
export async function moneroHeight(c: RuntimeConfig): Promise<number> {
  const r = await fetch(`${moneroNode(c)}/json_rpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "0", method: "get_block_count" }),
  });
  const j = await r.json();
  const n = Number(j?.result?.count);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Monero node did not answer");
  return n - 1;
}
