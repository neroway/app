/**
 * Weekly burn reports from chain reads only: the BuybackVault's `Burned` and `AuctionFilled` logs, grouped by the
 * vault's own 7-day epochs from `epochOrigin`. The week's budget is `epochBudget` read at the week's last burn block.
 * Logs are read in spans and kept in this browser (public data), so a later visit reads only the blocks since.
 */
import { formatEther, formatUnits, parseAbi } from "viem";
import { client } from "../data/chain";
import type { BurnReport } from "../data/types";
import { runtimeConfig } from "../runtime";
import { burnEvents, headBlock, type BurnEvent } from "./escrow";
import type { Hex } from "./types";

const VAULT = parseAbi(["function epochOrigin() view returns (uint64)", "function epochBudget() view returns (uint256)", "function EPOCH() view returns (uint256)"]);
const fmt = (v: bigint, d = 18) => formatUnits(v, d).replace(/(\.\d{6})\d+$/, "$1");

export async function burnReports(): Promise<BurnReport[]> {
  const cfg = await runtimeConfig();
  if (!cfg.routeApp) return [];
  const chain = cfg.chains.find((c) => c.buybackVault);
  if (!chain?.buybackVault) return [];
  const vault = chain.buybackVault as Hex;
  const c = client(chain.id);
  const [origin, epoch] = await Promise.all([
    c.readContract({ address: vault, abi: VAULT, functionName: "epochOrigin" }),
    c.readContract({ address: vault, abi: VAULT, functionName: "EPOCH" }),
  ]);
  if (origin === 0n) return [];
  const events = await readEvents(chain.id, vault, BigInt(chain.fromBlock));
  const weeks = new Map<number, typeof events>();
  for (const e of events) {
    const n = Number((BigInt(e.time) - origin) / epoch) + 1;
    weeks.set(n, [...(weeks.get(n) ?? []), e]);
  }
  const out: BurnReport[] = [];
  for (const [n, list] of weeks) {
    const last = list[list.length - 1];
    const budget = await c.readContract({ address: vault, abi: VAULT, functionName: "epochBudget", blockNumber: last.block }).catch(() => null);
    out.push({
      n,
      weekStart: Number(origin + BigInt(n - 1) * epoch),
      weekEnd: Number(origin + BigInt(n) * epoch),
      feesReceivedEth: budget === null ? "" : formatEther(budget).replace(/(\.\d{6})\d+$/, "$1"),
      buybackEth: fmt(list.reduce((s, e) => s + e.ethIn, 0n)),
      tokensBought: fmt(list.reduce((s, e) => s + e.bought, 0n)),
      tokensBurned: fmt(list.reduce((s, e) => s + e.burned, 0n)),
      burnTx: last.tx,
    });
  }
  return out.sort((a, b) => b.n - a.n);
}

const MAX_PASSES = 4;

interface Cached {
  next: string;
  events: (Omit<BurnEvent, "block" | "ethIn" | "bought" | "burned"> & { block: string; ethIn: string; bought: string; burned: string })[];
}

/** Every burn event up to the head, from this browser's copy plus the blocks read since. */
async function readEvents(chainId: number, vault: Hex, fromBlock: bigint): Promise<BurnEvent[]> {
  const key = `neroway:burn:v1:${chainId}:${vault.toLowerCase()}`;
  let cached: Cached | null = null;
  try {
    cached = JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {}
  const events: BurnEvent[] = (cached?.events ?? []).map((e) => ({ ...e, block: BigInt(e.block), ethIn: BigInt(e.ethIn), bought: BigInt(e.bought), burned: BigInt(e.burned) }));
  let next = cached ? BigInt(cached.next) : fromBlock;
  if (next < fromBlock) next = fromBlock;
  const head = await headBlock(chainId);
  for (let pass = 0; pass < MAX_PASSES && next <= head; pass++) {
    const res = await burnEvents(chainId, vault, next, head);
    events.push(...res.events);
    next = res.next;
    const save: Cached = { next: next.toString(), events: events.map((e) => ({ ...e, block: e.block.toString(), ethIn: e.ethIn.toString(), bought: e.bought.toString(), burned: e.burned.toString() })) };
    try {
      localStorage.setItem(key, JSON.stringify(save));
    } catch {}
  }
  return events.sort((a, b) => Number(a.block - b.block));
}
