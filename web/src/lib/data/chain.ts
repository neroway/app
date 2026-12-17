import { createPublicClient, custom, isAddress, type PublicClient } from "viem";
import { ALL_CHAINS, type ChainId } from "../chains";
import { rpcCall } from "../runtime";
import type { Address, ChainSnapshot, DestinationCheck } from "./types";

const clients = new Map<string, PublicClient>();

/** A read client whose every call goes to the RPC the host serves for the chain (see `rpcCall`). */
export function client(chainId: ChainId): PublicClient {
  const key = String(chainId);
  let c = clients.get(key);
  if (!c) {
    const chain = ALL_CHAINS.find((x) => x.id === chainId);
    c = createPublicClient({ chain, transport: custom({ request: ({ method, params }) => rpcCall(chainId, method, params) }, { retryCount: 1 }) }) as PublicClient;
    clients.set(key, c);
  }
  return c;
}

/** the only reads the planner makes are nonce, balance and code of a destination. */
export async function checkDestination(chainId: ChainId, address: string): Promise<DestinationCheck | null> {
  if (!isAddress(address)) return null;
  try {
    const c = client(chainId);
    const [nonce, balance, code] = await Promise.all([
      c.getTransactionCount({ address: address as Address }),
      c.getBalance({ address: address as Address }),
      c.getCode({ address: address as Address }),
    ]);
    return { address: address as Address, chainId, nonce, hasBalance: balance > 0n, hasCode: !!code && code !== "0x" };
  } catch {
    return null;
  }
}

export function hasHistory(d: DestinationCheck): boolean {
  return d.nonce > 0 || d.hasBalance || d.hasCode;
}

/** Latest height and gas price, read live for the proof section. */
export async function snapshot(chainId: ChainId): Promise<ChainSnapshot | null> {
  try {
    const c = client(chainId);
    const [height, gas] = await Promise.all([c.getBlockNumber(), c.getGasPrice()]);
    return { chainId, height, gasGwei: Number(gas) / 1e9, readAt: Date.now() };
  } catch {
    return null;
  }
}
