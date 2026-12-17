/**
 * Relayer client, API v1. The browser hands each route's signed orders over once and keeps every
 * signature, so the user can submit any order themselves. Execution state is read from the escrow; the relayer's own
 * route view is shown beside it.
 */
import type { RuntimeConfig } from "../runtime";
import type { EscrowPlan, Hex } from "./types";
import type { OrderMessage } from "@/engine/protocol";

export interface RelayerChain {
  chainId: number;
  escrow: Hex;
  domain: { name: string; version: string; chainId: number; verifyingContract: Hex };
  minFee: Record<string, string>;
  /** The smallest fee a stock-buy order may carry, where the relayer sets one. */
  minStockFee?: string;
}

export interface BundleResult {
  routeId: Hex;
  receiver: Hex;
  accepted: { index: number; executeAfter: string }[];
  rejected: { index: number; error: string; message: string }[];
}

export interface RelayerRoute {
  receiver: Hex;
  receiverDeployed: boolean;
  credited: Record<string, string>;
  orders: { index: number; kind: number; state: string; executeAfter: string; attempts: number; lastError: string | null; txHash: Hex | null }[];
}

async function call<T>(c: RuntimeConfig, path: string, body?: unknown): Promise<T> {
  if (!c.relayer) throw new Error("No relayer is served here.");
  const r = await fetch(`${c.relayer}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.message ?? `The relayer did not answer (${r.status}).`), { code: j?.error, status: r.status });
  return j as T;
}

export const relayerChains = (c: RuntimeConfig) => call<RelayerChain[]>(c, "/v1/chains");

/** Store one route's orders. Refused orders are an error: the route must not wait on an order nobody will run. */
export async function submitBundle(c: RuntimeConfig, plan: EscrowPlan, signer: Hex, salt: Hex): Promise<BundleResult> {
  const chains = await relayerChains(c);
  const ch = chains.find((x) => x.chainId === plan.chainId);
  if (!ch) throw new Error(`The relayer does not serve chain ${plan.chainId}.`);
  if (ch.escrow.toLowerCase() !== plan.escrow.toLowerCase() || ch.domain.verifyingContract.toLowerCase() !== plan.escrow.toLowerCase())
    throw new Error("The relayer serves a different escrow than this site reads.");
  const res = await call<BundleResult>(c, "/v1/bundles", {
    chainId: plan.chainId,
    signer,
    salt,
    collectTokens: ["0x0000000000000000000000000000000000000000"],
    orders: plan.orders.map((o) => ({ order: o.order, signature: o.signature })),
  });
  if (res.receiver.toLowerCase() !== plan.receiver.toLowerCase()) throw new Error("The relayer reports a different Receiver for this route.");
  if (res.rejected.length) throw new Error(`The relayer refused order ${res.rejected[0].index}: ${res.rejected[0].message}`);
  checkAccepted(plan.orders.map((o) => o.order.index), res);
  return res;
}

/** Every signed index must be in the relayer's accepted set (L1); an answer that drops one is not a stored bundle. */
export function checkAccepted(signed: number[], res: Pick<BundleResult, "accepted">) {
  const got = new Set(res.accepted.map((a) => a.index));
  const missing = signed.filter((i) => !got.has(i));
  if (missing.length) throw new Error(`The relayer did not store order ${missing[0]}. The route waits until it does.`);
}

export async function submitOne(c: RuntimeConfig, chainId: number, signer: Hex, salt: Hex, order: OrderMessage, signature: Hex): Promise<BundleResult> {
  const res = await call<BundleResult>(c, "/v1/bundles", { chainId, signer, salt, orders: [{ order, signature }] });
  if (res.rejected.length) throw new Error(`The relayer refused it: ${res.rejected[0].message}`);
  checkAccepted([order.index], res);
  return res;
}

export async function relayerRoute(c: RuntimeConfig, chainId: number, routeId: Hex): Promise<RelayerRoute | null> {
  try {
    return await call<RelayerRoute>(c, `/v1/routes/${chainId}/${routeId}`);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** Relays a signed `invalidate(salt, indices, signature)` at no fee; the user may also send it directly. */
export function submitInvalidation(c: RuntimeConfig, chainId: number, salt: Hex, indices: number[], signature: Hex) {
  return call<{ routeId: Hex; txHash: Hex }>(c, "/v1/invalidations", { chainId, salt, indices, signature });
}

export function relayerHealth(c: RuntimeConfig) {
  return call<{ ok: boolean; uptimeSec: number; chains: { chainId: number; head: string; relayerBalance: string; routes: number; pending: number }[] }>(c, "/v1/health");
}
