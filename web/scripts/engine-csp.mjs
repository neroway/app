// Content security policies of the two engine workers (APP-2). One source for the build
// (scripts/csp.mjs writes out/_headers) and for the headers of whatever serves the site.
//
// The keystore worker needs no network at all (IndexedDB is not governed by CSP). The wallet worker talks only to the
// Monero node, on the daemon paths the wasm wallet calls (read from the monero-ts 0.11.23 wasm, 2026-12-13). A CSP
// source cannot give 'self' a path, so the policy names the serving origin: ORIGIN stands for it and is filled in
// where the request is answered (the gateway from its Host, the Pages function from the request URL, Caddy from the
// X-Forwarded-Host the Pages function sets).

export const ORIGIN = "__ORIGIN__";

/** Daemon paths of monero-ts 0.11.23's wallet: JSON-RPC, block and output reads, pool hashes, key images, broadcast. */
export const MONERO_PATHS = [
  "/json_rpc",
  "/getblocks.bin",
  "/getblocks_by_height.bin",
  "/gethashes.bin",
  "/get_outs.bin",
  "/get_output_distribution.bin",
  "/get_transaction_pool_hashes.bin",
  "/gettransactions",
  "/is_key_image_spent",
  "/sendrawtransaction",
];

const BASE = ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"];

/**
 * The keystore starts the wallet workers itself, so it may load worker scripts from /engine/ at the
 * serving origin and nothing else; it still reaches no network.
 */
export const KEYSTORE_POLICY = [...BASE.slice(0, 2), "connect-src 'none'", `worker-src ${ORIGIN}/engine/`, ...BASE.slice(3)].join("; ");

/** `node` is the runtime file's monero.node: "self" (proxied at this origin) or the node's own https origin. */
export function walletPolicy(node = "self") {
  const origin = !node || node === "self" ? ORIGIN : new URL(node).origin;
  return [...BASE.slice(0, 2), `connect-src ${MONERO_PATHS.map((p) => origin + p).join(" ")}`, ...BASE.slice(2)].join("; ");
}

/** The worker a path serves, or null: /engine/keystore-<hash>.js and /engine/wallet-<hash>.js. */
export function engineWorker(path) {
  const m = /^\/engine\/(keystore|wallet)-[\w-]+\.js$/.exec(path);
  return m ? m[1] : null;
}

/** The finished policy for one worker path at one origin (no trailing slash), or null for any other path. */
export function enginePolicyFor(path, origin, node = "self") {
  const w = engineWorker(path);
  if (!w) return null;
  return (w === "keystore" ? KEYSTORE_POLICY : walletPolicy(node)).replaceAll(ORIGIN, origin);
}
