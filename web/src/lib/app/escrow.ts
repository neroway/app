/** RouteEscrow and BuybackVault reads . Every figure the route app shows about the escrow is read here. */
import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbi, parseAbiItem } from "viem";
import { client } from "../data/chain";
import { scanRange } from "./logs";
import type { OrderMessage } from "@/engine/protocol";
import type { Hex } from "./types";

export const ESCROW_ABI = parseAbi([
  "function receiverOf(bytes32 routeId) view returns (address)",
  "function usedBitmap(bytes32 routeId) view returns (uint256)",
  "function balanceOf(bytes32 routeId, address token) view returns (uint256)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function execute((bytes32 salt,uint8 index,uint8 kind,address token,address recipient,uint256 amount,address tokenOut,uint16 maxSlippageBps,uint256 minOut,uint64 notBefore,uint64 expiry,uint256 relayerFee) o, bytes sig)",
  "event Executed(bytes32 indexed routeId, uint8 index, uint8 kind)",
  "event Collected(bytes32 indexed routeId, address indexed token, uint256 amount)",
]);

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function symbol() view returns (string)", "function decimals() view returns (uint8)"]);

export function routeIdOf(signer: Hex, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [signer, salt]));
}

export async function receiverOf(chainId: number, escrow: Hex, routeId: Hex): Promise<Hex> {
  return client(chainId).readContract({ address: escrow, abi: ESCROW_ABI, functionName: "receiverOf", args: [routeId] }) as Promise<Hex>;
}

export async function usedIndices(chainId: number, escrow: Hex, routeId: Hex): Promise<Set<number>> {
  const bits = (await client(chainId).readContract({ address: escrow, abi: ESCROW_ABI, functionName: "usedBitmap", args: [routeId] })) as bigint;
  const s = new Set<number>();
  for (let i = 0; i < 256; i++) if ((bits >> BigInt(i)) & 1n) s.add(i);
  return s;
}

export async function routeBalance(chainId: number, escrow: Hex, routeId: Hex, token: Hex): Promise<bigint> {
  return client(chainId).readContract({ address: escrow, abi: ESCROW_ABI, functionName: "balanceOf", args: [routeId, token] }) as Promise<bigint>;
}

/** Head block, read fresh (no client cache), so a log cursor never skips blocks a later read has not seen. */
export async function headBlock(chainId: number): Promise<bigint> {
  return client(chainId).getBlockNumber({ cacheTime: 0 });
}

const EXECUTED = parseAbiItem("event Executed(bytes32 indexed routeId, uint8 index, uint8 kind)");

/** This route's `Executed` logs in [from, to], read in spans; `next` is the first block not read yet. */
export async function executedTxs(chainId: number, escrow: Hex, routeId: Hex, from: bigint, to: bigint, maxCalls = 20): Promise<{ txs: Record<number, Hex>; next: bigint }> {
  const c = client(chainId);
  const { items, next } = await scanRange((f, t) => c.getLogs({ address: escrow, event: EXECUTED, args: { routeId }, fromBlock: f, toBlock: t }), from, to, { maxCalls });
  return { txs: Object.fromEntries(items.map((l) => [Number(l.args.index), l.transactionHash as Hex])), next };
}

export async function tokenBalance(chainId: number, token: Hex | null, holder: Hex): Promise<bigint> {
  const c = client(chainId);
  if (!token) return c.getBalance({ address: holder });
  return c.readContract({ address: token, abi: ERC20, functionName: "balanceOf", args: [holder] }) as Promise<bigint>;
}

export async function tokenInfo(chainId: number, token: Hex): Promise<{ symbol: string; decimals: number }> {
  const c = client(chainId);
  const [symbol, decimals] = await Promise.all([
    c.readContract({ address: token, abi: ERC20, functionName: "symbol" }) as Promise<string>,
    c.readContract({ address: token, abi: ERC20, functionName: "decimals" }) as Promise<number>,
  ]);
  return { symbol, decimals: Number(decimals) };
}

/** Calldata for "submit it yourself": any wallet may send it and receives the signed relayer fee. */
export function executeCalldata(order: OrderMessage, signature: Hex): Hex {
  return encodeFunctionData({
    abi: ESCROW_ABI,
    functionName: "execute",
    args: [
      {
        salt: order.salt,
        index: order.index,
        kind: order.kind,
        token: order.token,
        recipient: order.recipient,
        amount: BigInt(order.amount),
        tokenOut: order.tokenOut,
        maxSlippageBps: order.maxSlippageBps,
        minOut: BigInt(order.minOut),
        notBefore: BigInt(order.notBefore),
        expiry: BigInt(order.expiry),
        relayerFee: BigInt(order.relayerFee),
      },
      signature,
    ],
  });
}

// ---------- BuybackVault: the burn page reads these events only ----------

export interface BurnEvent {
  kind: "buyback" | "auction";
  block: bigint;
  time: number;
  tx: Hex;
  ethIn: bigint;
  bought: bigint;
  burned: bigint;
}

const BURNED = parseAbiItem("event Burned(uint256 ethIn, uint256 bought, uint256 burned)");
const FILLED = parseAbiItem("event AuctionFilled(uint256 indexed slot, address indexed taker, uint256 lot, uint256 tokensBurned, uint256 newRefRate)");

/** The vault's burn events in [from, to], read in spans; `next` is the first block not read yet. */
export async function burnEvents(chainId: number, vault: Hex, from: bigint, to: bigint, maxCalls = 60): Promise<{ events: BurnEvent[]; next: bigint }> {
  const c = client(chainId);
  const blocks = new Map<bigint, number>();
  const timeOf = async (b: bigint) => {
    if (!blocks.has(b)) blocks.set(b, Number((await c.getBlock({ blockNumber: b })).timestamp));
    return blocks.get(b)!;
  };
  const { items: out, next } = await scanRange(
    async (f, t): Promise<BurnEvent[]> => {
      const [burned, filled] = await Promise.all([
        c.getLogs({ address: vault, event: BURNED, fromBlock: f, toBlock: t }),
        c.getLogs({ address: vault, event: FILLED, fromBlock: f, toBlock: t }),
      ]);
      const got: BurnEvent[] = [];
      for (const l of burned)
        got.push({ kind: "buyback", block: l.blockNumber!, time: await timeOf(l.blockNumber!), tx: l.transactionHash!, ethIn: l.args.ethIn!, bought: l.args.bought!, burned: l.args.burned! });
      for (const l of filled)
        got.push({ kind: "auction", block: l.blockNumber!, time: await timeOf(l.blockNumber!), tx: l.transactionHash!, ethIn: l.args.lot!, bought: l.args.tokensBurned!, burned: l.args.tokensBurned! });
      return got;
    },
    from,
    to,
    { maxCalls },
  );
  return { events: out.sort((a, b) => Number(a.block - b.block)), next };
}

/**
 * Chain evidence that a route index was used before: on any configured escrow chain its Receiver has
 * code or a balance, or the escrow holds a balance or a used order bit for its route id. Returns the first reason
 * found, or null. Reads only; the W1 part of the test (outputs since the restore height) is separate.
 */
export async function receiverEvidence(chains: { id: number; escrow?: Hex | null }[], routeId: Hex): Promise<string | null> {
  for (const ch of chains) {
    if (!ch.escrow) continue;
    const c = client(ch.id);
    const receiver = await receiverOf(ch.id, ch.escrow, routeId);
    const [code, bal, bits, held] = await Promise.all([
      c.getCode({ address: receiver }),
      c.getBalance({ address: receiver }),
      c.readContract({ address: ch.escrow, abi: ESCROW_ABI, functionName: "usedBitmap", args: [routeId] }) as Promise<bigint>,
      routeBalance(ch.id, ch.escrow, routeId, "0x0000000000000000000000000000000000000000"),
    ]);
    if (code && code !== "0x") return `its Receiver has code on chain ${ch.id}`;
    if (bal > 0n) return `its Receiver holds a balance on chain ${ch.id}`;
    if (bits !== 0n) return `it has run orders on chain ${ch.id}`;
    if (held > 0n) return `the escrow holds a balance for it on chain ${ch.id}`;
  }
  return null;
}
