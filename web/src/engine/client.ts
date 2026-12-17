/**
 * Page side of the engine. Starts the keystore worker; the keystore starts one wallet worker per Monero wallet and
 * gives it its spend key itself. The page talks to each wallet on a control port. Every result is public
 * data.
 */
import type { KeystoreApi, WalletApi } from "./protocol";
import type { MoneroLabel, MoneroNetwork } from "./keys";

type Fn<T> = T extends () => infer R ? () => Promise<R> : T extends (a: infer A) => infer R ? (a: A) => Promise<R> : never;
type Remote<T> = { [K in keyof T]: Fn<T[K]> } & { terminate(): void; on(event: string, cb: (data: unknown) => void): () => void };

let manifest: Promise<{ keystore: string; wallet: string }> | null = null;
function files() {
  manifest ??= fetch("/engine/manifest.json", { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error("engine files missing");
    return r.json();
  });
  return manifest;
}

interface Endpoint {
  postMessage(m: unknown, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent) => void) | null;
}

/** A typed proxy over a worker or a port that speaks engine/protocol.ts. `fail` rejects every call in flight. */
function remote<T>(ep: Endpoint, kill: () => void): Remote<T> & { fail(why: string): void } {
  let next = 1;
  let dead: string | null = null;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const listeners = new Map<string, Set<(d: unknown) => void>>();
  let readyResolve!: () => void;
  const ready = new Promise<void>((r) => (readyResolve = r));
  const fail = (why: string) => {
    dead ??= why;
    for (const p of pending.values()) p.reject(new Error(why));
    pending.clear();
  };
  ep.onmessage = (e) => {
    const m = e.data;
    if (m.id === 0) return readyResolve();
    if (m.id === -1) return listeners.get(m.event)?.forEach((cb) => cb(m.data));
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.result);
    else p.reject(new Error(m.error));
  };
  const call = async (cmd: string, args: unknown) => {
    if (dead) throw new Error(dead);
    await ready;
    return new Promise((resolve, reject) => {
      if (dead) return reject(new Error(dead));
      const id = next++;
      pending.set(id, { resolve, reject });
      const transfer = args && typeof args === "object" && "port" in (args as object) ? [(args as { port: MessagePort }).port] : [];
      ep.postMessage({ id, cmd, args }, transfer);
    });
  };
  return new Proxy({} as Remote<T> & { fail(why: string): void }, {
    get(_, prop: string) {
      if (prop === "terminate")
        return () => {
          fail("engine worker closed");
          kill();
        };
      if (prop === "fail") return fail;
      if (prop === "on")
        return (event: string, cb: (d: unknown) => void) => {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)!.add(cb);
          return () => listeners.get(event)!.delete(cb);
        };
      if (prop === "then") return undefined;
      return (args: unknown) => call(prop, args);
    },
  });
}

function workerRemote<T>(file: string) {
  const worker = new Worker(`/engine/${file}`, { type: "module", name: file.split("-")[0] });
  const r = remote<T>(worker as unknown as Endpoint, () => worker.terminate());
  worker.onerror = (e) => r.fail(e.message || "engine worker failed");
  return r;
}

let keystore: Remote<KeystoreApi> | null = null;

export async function getKeystore(): Promise<Remote<KeystoreApi>> {
  if (!keystore) keystore = workerRemote<KeystoreApi>((await files()).keystore);
  return keystore;
}

export type WalletHandle = Remote<WalletApi>;

/**
 * Opens one wallet of a route. The keystore starts its worker and gives it the spend key; the page gets a control
 * port. Refused when the wallet the keystore derives is not the one `address` names.
 */
export async function openWallet(a: {
  index: number;
  label: MoneroLabel;
  address: string;
  restoreHeight: number;
  node: string;
  network: MoneroNetwork;
}): Promise<WalletHandle> {
  const ks = await getKeystore();
  const ch = new MessageChannel();
  let handle = 0;
  let off = () => {};
  const w = remote<WalletApi>(ch.port1, () => {
    off();
    ch.port1.close();
    if (handle) void ks.closeWallet({ handle }).catch(() => {});
  });
  off = ks.on("wallet-failed", (d) => {
    const x = d as { handle: number; error: string };
    if (x.handle === handle) w.fail(x.error || "wallet worker failed");
  });
  try {
    const r = await ks.openWallet({ index: a.index, label: a.label, network: a.network, restoreHeight: a.restoreHeight, node: a.node, wallet: (await files()).wallet, port: ch.port2 });
    handle = r.handle;
    if (r.address !== a.address) throw new Error("this wallet is not the one the route names");
  } catch (e) {
    w.terminate();
    throw e;
  }
  return w;
}
