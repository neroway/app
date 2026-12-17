/**
 * Earlier routes of this seed, in the browser: the restore gap scan, and the recovery
 * of Monero still sitting in a route's W1 or W2 wallets, and of ETH left in a route's hop wallets.
 */
import { getKeystore, openWallet, type WalletHandle } from "@/engine/client";
import type { MoneroLabel } from "@/engine/keys";
import type { WalletStatus } from "@/engine/protocol";
import { moneroHeight, moneroNode, rpcCall, type RuntimeConfig } from "../runtime";
import { receiverEvidence, routeIdOf } from "./escrow";
import { gapScan, heightFor } from "./recover";
import { forwardPlan } from "./routing";
import { routesDb } from "./store";

/**
 * Indices of this seed in use, by a record in this browser or a Receiver with chain evidence; the route counter moves
 * past the last one so a new route never takes a used index.
 */
export async function findEarlierRoutes(cfg: RuntimeConfig): Promise<number[]> {
  const ks = await getKeystore();
  const used = await gapScan(async (i) => {
    if (await routesDb.has(`r${i}`)) return true;
    const p = await ks.publicRoute({ index: i, network: cfg.monero.network, labels: [] });
    return !!(await receiverEvidence(cfg.chains, routeIdOf(p.signer, p.routeSalt)));
  });
  if (used.length) await routesDb.skipPast(Math.max(...used));
  return used;
}

export interface RecoveredWallet {
  index: number;
  label: MoneroLabel;
  status: WalletStatus;
  handle: WalletHandle;
}

/**
 * Opens and reads a route's wallets from `since` (ms) on: W1, then W2a, W2b and so on while each one before it has
 * received. `onWallet` sees each wallet as it finishes reading. The caller closes the handles.
 */
export async function readRouteWallets(cfg: RuntimeConfig, index: number, since: number, onWallet: (w: RecoveredWallet) => void): Promise<RecoveredWallet[]> {
  const ks = await getKeystore();
  const network = cfg.monero.network;
  const labels: MoneroLabel[] = ["W1", "W2a", "W2b", "W2c", "W2d"];
  const pub = await ks.publicRoute({ index, network, labels });
  const restoreHeight = heightFor(since, await moneroHeight(cfg));
  const out: RecoveredWallet[] = [];
  for (const label of labels) {
    const handle = await openWallet({ index, label, address: pub.monero[label]!.address, restoreHeight, node: moneroNode(cfg), network });
    await handle.sync();
    const w = { index, label, status: await handle.status(), handle };
    out.push(w);
    onWallet(w);
    // W2 wallets are used in order; the first one that never received ends the list.
    if (label !== "W1" && w.status.incoming.length === 0) break;
    if (label === "W1" && w.status.outgoing.length === 0) break;
  }
  return out;
}

/** Sends the whole spendable balance of each wallet to `address`; returns the transaction ids. */
export async function sweepWallets(cfg: RuntimeConfig, wallets: RecoveredWallet[], address: string): Promise<string[]> {
  const hashes: string[] = [];
  for (const w of wallets) {
    if (BigInt(w.status.unlocked) === 0n) continue;
    const r = await w.handle.sweep({ address: address.trim(), minConfirmations: cfg.monero.confirmations });
    hashes.push(...r.hashes);
  }
  return hashes;
}

/** A hop wallet of an earlier route that still holds ETH on the hop chain (recovery sweeps hop wallets). */
export interface HopHolding {
  index: number;
  piece: number;
  chainId: number;
  wallet: `0x${string}`;
  wei: bigint;
}

/** At most this many hop pieces per route (the per-route cap in pieces of the hop's maximum). */
const HOP_PIECES = 10;

/**
 * Hop wallets of the given route numbers that hold ETH on the hop chain. Pieces are used in order, so a route's scan
 * stops at the first hop wallet that never sent and holds nothing.
 */
export async function readHopWallets(cfg: RuntimeConfig, indices: number[]): Promise<HopHolding[]> {
  const hop = cfg.exchange?.hop;
  if (!hop) return [];
  const ks = await getKeystore();
  const out: HopHolding[] = [];
  for (const index of indices) {
    const { addresses } = await ks.hopWallets({ index, pieces: HOP_PIECES });
    for (let piece = 0; piece < addresses.length; piece++) {
      const wallet = addresses[piece];
      const wei = BigInt((await rpcCall(hop.via, "eth_getBalance", [wallet, "latest"])) as string);
      if (wei > 0n) out.push({ index, piece, chainId: hop.via, wallet, wei });
      else if (BigInt((await rpcCall(hop.via, "eth_getTransactionCount", [wallet, "latest"])) as string) === 0n) break;
    }
  }
  return out;
}

/** Sends each hop wallet's ETH, less its gas, to `to`; returns the transaction hashes. A wallet holding only dust is left. */
export async function sweepHopWallets(holdings: HopHolding[], to: `0x${string}`): Promise<string[]> {
  const ks = await getKeystore();
  const hashes: string[] = [];
  for (const h of holdings) {
    const fwd = forwardPlan(h.wei, BigInt((await rpcCall(h.chainId, "eth_gasPrice")) as string));
    if (!fwd) continue;
    const nonce = Number(BigInt((await rpcCall(h.chainId, "eth_getTransactionCount", [h.wallet, "pending"])) as string));
    const { raw } = await ks.signHopTx({
      index: h.index,
      piece: h.piece,
      tx: { chainId: h.chainId, to, value: fwd.value.toString(), nonce, gas: fwd.gas.toString(), maxFeePerGas: fwd.maxFeePerGas.toString(), maxPriorityFeePerGas: "0" },
    });
    hashes.push((await rpcCall(h.chainId, "eth_sendRawTransaction", [raw])) as string);
  }
  return hashes;
}
