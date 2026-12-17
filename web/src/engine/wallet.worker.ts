/**
 * One Monero wallet per worker: W1, W2a, W2b, W2c or W2d of one route. The keystore worker starts this
 * worker itself: `open` and its spend key come from the keystore, on this worker's own channel; the page
 * talks to the wallet on a control port the keystore attaches, which accepts every command but `open`. The page only
 * ever gets addresses, heights, balances and tx ids back. Spending is refused until every incoming output has the
 * confirmation threshold, whatever the page asks.
 */
import moneroTs from "monero-ts";
import { MIN_CONFIRMATIONS, type WalletStatus } from "./protocol";
import type { MoneroLabel, MoneroNetwork } from "./keys";

// monero-ts's wasm glue reads these from `this`, rewritten to globalThis at build time (engine.vite.config.mjs).
const g = globalThis as unknown as Record<string, unknown>;
g.HttpClient = moneroTs.HttpClient;
g.LibraryUtils = moneroTs.LibraryUtils;
g.GenUtils = moneroTs.GenUtils;

const NETWORK_TYPE: Record<MoneroNetwork, number> = {
  mainnet: moneroTs.MoneroNetworkType.MAINNET,
  stagenet: moneroTs.MoneroNetworkType.STAGENET,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let wallet: any = null;
let label = "";
let address = "";
let node = "";
let network: MoneroNetwork = "stagenet";

/** Where answers and events for the page go: the control port once attached, else this worker's parent. */
let control: MessagePort | null = null;
const emit = (event: string, data: unknown) => (control ?? self).postMessage({ id: -1, event, data });

function requireWallet() {
  if (!wallet) throw new Error("wallet not open");
  return wallet;
}

async function daemonHeight(uri: string): Promise<number> {
  const d = await moneroTs.connectToDaemonRpc({ uri, proxyToWorker: false });
  return Number(await d.getHeight());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function incoming(w: any) {
  const txs = await w.getTxs({ isIncoming: true });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return txs.map((t: any) => ({
    hash: t.getHash() as string,
    amount: String(t.getIncomingAmount?.() ?? 0n),
    confirmations: Number(t.getNumConfirmations() ?? 0),
    height: t.getHeight() ?? null,
  }));
}

async function gate(minConfirmations: number) {
  const need = Math.max(MIN_CONFIRMATIONS, Math.floor(minConfirmations));
  const conf = await incoming(requireWallet());
  if (conf.length === 0) throw new Error(`APP-4: ${label} has no incoming transaction`);
  const low = conf.filter((c: { confirmations: number }) => c.confirmations < need);
  if (low.length) throw new Error(`APP-4: ${label} has ${low.length} incoming below ${need} confirmations`);
}

const handlers: Record<string, (a: never) => unknown> = {
  async daemonHeight({ node: uri }: { node: string }) {
    return { height: await daemonHeight(uri) };
  },

  async open(a: { label: MoneroLabel; address: string; restoreHeight: number; node: string; network: MoneroNetwork; port: MessagePort }) {
    if (wallet) throw new Error("wallet already open");
    const key = await new Promise<{ privateSpendKey: string; address: string }>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("no key arrived")), 30_000);
      a.port.onmessage = (e) => {
        clearTimeout(t);
        a.port.close();
        resolve(e.data);
      };
    });
    if (key.address !== a.address) throw new Error("key is for another wallet");
    label = a.label;
    node = a.node;
    network = a.network;
    wallet = await moneroTs.createWalletFull({
      networkType: NETWORK_TYPE[network],
      password: crypto.randomUUID(), // in-memory wallet; the password only satisfies the API
      privateSpendKey: key.privateSpendKey,
      restoreHeight: a.restoreHeight,
      server: { uri: node },
      proxyToWorker: false,
    });
    key.privateSpendKey = "";
    address = await wallet.getPrimaryAddress();
    if (address !== a.address) throw new Error(`monero-ts address for ${label} differs from the spec derivation`);
    return { address, restoreHeight: a.restoreHeight };
  },

  async sync() {
    const w = requireWallet();
    const t0 = performance.now();
    let last = -1;
    const listener = new (class extends moneroTs.MoneroWalletListener {
      async onSyncProgress(height: number, _start: number, end: number, pct: number) {
        if (pct - last >= 0.02 || pct === 1) {
          last = pct;
          emit("sync", { label, height, end, pct });
        }
      }
    })();
    await w.sync(listener);
    return { height: Number(await w.getHeight()), ms: Math.round(performance.now() - t0) };
  },

  async status(): Promise<WalletStatus> {
    const w = requireWallet();
    const out = await w.getTxs({ isOutgoing: true });
    return {
      label,
      address,
      height: Number(await w.getHeight()),
      daemonHeight: await daemonHeight(node),
      balance: String(await w.getBalance()),
      unlocked: String(await w.getUnlockedBalance()),
      incoming: await incoming(w),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      outgoing: out.map((t: any) => ({
        hash: t.getHash(),
        amount: String(t.getOutgoingAmount?.() ?? 0n),
        fee: String(t.getFee?.() ?? 0n),
        confirmations: Number(t.getNumConfirmations() ?? 0),
      })),
    };
  },

  async split({ outputs, minConfirmations }: { outputs: { address: string; amount: string }[]; minConfirmations: number }) {
    await gate(minConfirmations);
    const w = requireWallet();
    const destinations = outputs.map((o) => ({ address: o.address, amount: BigInt(o.amount) }));
    const tx = await w.createTx({ accountIndex: 0, destinations, priority: moneroTs.MoneroTxPriority.UNIMPORTANT, relay: false });
    const hash = await w.relayTx(tx);
    return { hash, fee: String(tx.getFee()) };
  },

  async sweep({ address: to, minConfirmations }: { address: string; minConfirmations: number }) {
    await gate(minConfirmations);
    const w = requireWallet();
    if (!(await moneroTs.MoneroUtils.isValidAddress(to, NETWORK_TYPE[network]))) throw new Error("not an address on this Monero network");
    const txs = await w.sweepUnlocked({ accountIndex: 0, address: to, priority: moneroTs.MoneroTxPriority.UNIMPORTANT, relay: false });
    const hashes = await w.relayTxs(txs);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sum = (f: (t: any) => bigint) => txs.reduce((a: bigint, t: any) => a + f(t), 0n);
    return { hashes, amount: String(sum((t) => t.getOutgoingAmount())), fee: String(sum((t) => t.getFee())) };
  },

  async close() {
    if (wallet) await wallet.close(false);
    wallet = null;
    return { ok: true };
  },
};

async function answer(to: { postMessage(m: unknown): void }, e: MessageEvent, allow: (cmd: string) => boolean) {
  const { id, cmd, args } = e.data || {};
  try {
    const h = handlers[cmd];
    if (!h || !allow(cmd)) throw new Error("unknown command " + cmd);
    to.postMessage({ id, ok: true, result: await h((args ?? {}) as never) });
  } catch (err) {
    to.postMessage({ id, ok: false, error: String((err as Error)?.message || err) });
  }
}

// The parent (the keystore worker) may attach the page's control port once, then open the wallet with its key.
self.onmessage = (e: MessageEvent) => {
  if (e.data?.cmd === "attach") {
    if (control) return self.postMessage({ id: e.data.id, ok: false, error: "control port already attached" });
    const port: MessagePort = e.data.args.port;
    control = port;
    port.onmessage = (m) => void answer(port, m, (cmd) => cmd !== "open");
    port.postMessage({ id: 0, ok: true, result: { ready: true } });
    return self.postMessage({ id: e.data.id, ok: true, result: { attached: true } });
  }
  void answer(self, e, () => true);
};

self.postMessage({ id: 0, ok: true, result: { ready: true } });
