/**
 * Keystore worker. Holds the master seed while unlocked and nothing else does. The seed's entropy is kept in
 * IndexedDB encrypted with AES-GCM under a key from the user's password (PBKDF2-SHA256); the page receives the words
 * once, on creation, for the backup screen, and public values after that. Route signer keys sign EIP-712 orders here.
 * Wallet workers are started here, nested: each gets its spend key on a channel this worker owns, and the
 * page gets only a control port to the wallet, which refuses `open`. No command hands a private key to the page.
 */
import { privateKeyToAccount } from "viem/accounts";
import { bytesToHex } from "@noble/hashes/utils";
import {
  deriveRoute,
  entropyOf,
  hopAKey,
  routeKey,
  masterSeedFromMnemonic,
  mnemonicOf,
  newMnemonic,
  publicRoute,
  type MoneroLabel,
  type MoneroNetwork,
} from "./keys";
import { openRecord, recordsKey, sealRecord, type SealedRecord } from "./records";
import { KEYSTORE_ACTIVITY, MIN_PASSWORD, type Eip712Domain, type Hex, type HopTx, type KeystoreStatus, type OrderMessage } from "./protocol";

const DB = "neroway-keystore";
const STORE = "vault";
const KDF_ITERATIONS = 600_000;
const AAD = new TextEncoder().encode("neroway/v1/vault");
const AUTO_LOCK_MS = 15 * 60_000;
const MAX_UINT = 2n ** 256n - 1n;

interface Vault {
  v: 1;
  iterations: number;
  salt: Uint8Array;
  iv: Uint8Array;
  ct: Uint8Array;
  createdAt: number;
}

let masterSeed: Uint8Array | null = null;
let lockTimer: ReturnType<typeof setTimeout> | null = null;
/** Records key (M6), derived from the seed on first use and dropped with it. */
let recKey: Promise<CryptoKey> | null = null;

/** Drops the seed from memory, zeroing its bytes first, and ends every wallet worker with its spend key (L5). */
function drop() {
  masterSeed?.fill(0);
  masterSeed = null;
  recKey = null;
  for (const n of wallets.values()) endWallet(n, "locked");
  wallets.clear();
  if (lockTimer) clearTimeout(lockTimer);
  lockTimer = null;
}

function touch() {
  if (lockTimer) clearTimeout(lockTimer);
  lockTimer = setTimeout(drop, AUTO_LOCK_MS);
}

const ACTIVITY = new Set<string>(KEYSTORE_ACTIVITY);

// ---------- wallet workers (M1) ----------

interface Nested {
  worker: Worker;
  next: number;
  pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>;
}
const wallets = new Map<number, Nested>();
let nextHandle = 1;
const WALLET_FILE = /^wallet-[\w-]+\.js$/;

function startWallet(file: string, handle: number): Promise<Nested> {
  if (!WALLET_FILE.test(file)) throw new Error("not a wallet worker file");
  const worker = new Worker(`/engine/${file}`, { type: "module", name: "wallet" });
  const n: Nested = { worker, next: 1, pending: new Map() };
  const fail = (why: string) => {
    endWallet(n, why);
    if (wallets.get(handle) === n) {
      wallets.delete(handle);
      self.postMessage({ id: -1, event: "wallet-failed", data: { handle, error: why } });
    }
  };
  return new Promise<Nested>((resolve, reject) => {
    const t = setTimeout(() => {
      worker.terminate();
      reject(new Error("wallet worker did not start"));
    }, 30_000);
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id === 0) {
        clearTimeout(t);
        return resolve(n);
      }
      const p = n.pending.get(m.id);
      if (!p) return;
      n.pending.delete(m.id);
      if (m.ok) p.resolve(m.result);
      else p.reject(new Error(m.error));
    };
    worker.onerror = (e) => {
      clearTimeout(t);
      e.preventDefault();
      reject(new Error(e.message || "wallet worker failed"));
      fail(e.message || "wallet worker failed");
    };
  });
}

/** Ends a wallet worker; calls in flight to it fail with `why`. */
function endWallet(n: Nested, why: string) {
  for (const p of n.pending.values()) p.reject(new Error(why));
  n.pending.clear();
  n.worker.terminate();
}

function callNested(n: Nested, cmd: string, args: unknown, transfer: Transferable[] = []): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = n.next++;
    n.pending.set(id, { resolve, reject });
    n.worker.postMessage({ id, cmd, args }, transfer);
  });
}

// ---------- IndexedDB ----------

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function readVault(): Promise<Vault | null> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction(STORE).objectStore(STORE).get("seed");
    r.onsuccess = () => resolve((r.result as Vault) ?? null);
    r.onerror = () => reject(r.error);
  });
}

async function writeVault(v: Vault | null): Promise<void> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, "readwrite");
    if (v) t.objectStore(STORE).put(v, "seed");
    else t.objectStore(STORE).delete("seed");
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

// ---------- encryption ----------

async function keyFrom(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function checkPassword(password: string) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters for the password.`);
}

async function seal(mnemonic: string, password: string) {
  checkPassword(password);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt, KDF_ITERATIONS);
  const entropy = entropyOf(mnemonic);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, entropy as BufferSource));
  entropy.fill(0);
  await writeVault({ v: 1, iterations: KDF_ITERATIONS, salt, iv, ct, createdAt: Date.now() });
}

async function open(password: string): Promise<Uint8Array> {
  const v = await readVault();
  if (!v) throw new Error("This browser holds no seed yet.");
  // A stored count below the constant can only come from a writer of this store: refuse it (M5).
  if (!(v.iterations >= KDF_ITERATIONS)) throw new Error("This seed store is not one this site wrote.");
  const key = await keyFrom(password, v.salt, v.iterations);
  let entropy: Uint8Array;
  try {
    entropy = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: v.iv as BufferSource, additionalData: AAD }, key, v.ct as BufferSource));
  } catch {
    throw new Error("That password does not open this seed.");
  }
  const seed = masterSeedFromMnemonic(mnemonicOf(entropy));
  entropy.fill(0);
  return seed;
}

function requireSeed(): Uint8Array {
  if (!masterSeed) throw new Error("locked");
  return masterSeed;
}

function recordsKeyNow(): Promise<CryptoKey> {
  const seed = requireSeed();
  recKey ??= recordsKey(seed);
  return recKey;
}

// ---------- EIP-712 ----------

const ORDER_TYPES = {
  Order: [
    { name: "salt", type: "bytes32" },
    { name: "index", type: "uint8" },
    { name: "kind", type: "uint8" },
    { name: "token", type: "address" },
    { name: "recipient", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "tokenOut", type: "address" },
    { name: "maxSlippageBps", type: "uint16" },
    { name: "minOut", type: "uint256" },
    { name: "notBefore", type: "uint64" },
    { name: "expiry", type: "uint64" },
    { name: "relayerFee", type: "uint256" },
  ],
} as const;

const INVALIDATE_TYPES = {
  Invalidate: [
    { name: "salt", type: "bytes32" },
    { name: "indices", type: "uint8[]" },
  ],
} as const;

/** Escrows of this build (scripts/pins.mjs), filled in by the engine build; empty in a build without pins. */
declare const __ESCROW_PINS__: Record<string, { escrow: string; receiverImplementation: string }>;
const PINS = typeof __ESCROW_PINS__ === "undefined" ? {} : __ESCROW_PINS__;

function checkDomain(d: Eip712Domain) {
  if (d.name !== "Neroway" || d.version !== "1" || !Number.isInteger(d.chainId) || !/^0x[0-9a-fA-F]{40}$/.test(d.verifyingContract)) {
    throw new Error("bad signing domain");
  }
  // M1: a build with pins signs only for its own escrow on each of its chains.
  if (Object.keys(PINS).length && PINS[String(d.chainId)]?.escrow.toLowerCase() !== d.verifyingContract.toLowerCase()) {
    throw new Error("this signing domain is not this site's escrow");
  }
}

/** Hop wallet `piece` of route `index`: the leg A hop's wallet on the hop chain. */
function hopAccount(index: number, piece: number) {
  return privateKeyToAccount(`0x${bytesToHex(hopAKey(routeKey(requireSeed(), index), piece))}`);
}

/** At most this many hop pieces per route: $100,000 in pieces of $10,000. */
const MAX_HOP_PIECES = 10;

function signerOf(index: number) {
  const r = deriveRoute(requireSeed(), index, { labels: [] });
  return { account: privateKeyToAccount(r.evm.privateKey), salt: r.routeSalt };
}

// ---------- commands ----------

async function status(): Promise<KeystoreStatus> {
  return { hasSeed: !!(await readVault()), unlocked: !!masterSeed };
}

const handlers: Record<string, (a: never) => unknown> = {
  status,
  // Re-arms the auto-lock (ACTIVITY) while a long task the user started runs; changes nothing else.
  keepOpen: status,

  async create({ password }: { password: string }) {
    checkPassword(password);
    if (await readVault()) throw new Error("This browser already holds a seed.");
    const mnemonic = newMnemonic();
    await seal(mnemonic, password);
    drop();
    masterSeed = masterSeedFromMnemonic(mnemonic);
    return { mnemonic }; // shown once for backup, never stored by the page
  },

  async restore({ mnemonic, password }: { mnemonic: string; password: string }) {
    checkPassword(password);
    // Like create: an existing vault is never replaced here; forget it first (L5).
    if (await readVault()) throw new Error("This browser already holds a seed.");
    const seed = masterSeedFromMnemonic(mnemonic);
    await seal(mnemonic, password);
    drop();
    masterSeed = seed;
    return status();
  },

  async unlock({ password }: { password: string }) {
    const seed = await open(password);
    drop();
    masterSeed = seed;
    return status();
  },

  async lock() {
    drop();
    return status();
  },

  async forget() {
    drop();
    await writeVault(null);
    return status();
  },

  async publicRoute({ index, network, labels }: { index: number; network: MoneroNetwork; labels: MoneroLabel[] }) {
    return publicRoute(deriveRoute(requireSeed(), index, { network, labels }));
  },

  async openWallet(a: { index: number; label: MoneroLabel; network: MoneroNetwork; restoreHeight: number; node: string; wallet: string; port: MessagePort }) {
    const w = deriveRoute(requireSeed(), a.index, { network: a.network, labels: [a.label] }).monero[a.label]!;
    const handle = nextHandle++;
    const n = await startWallet(a.wallet, handle);
    if (!masterSeed) {
      endWallet(n, "locked");
      throw new Error("locked");
    }
    wallets.set(handle, n);
    try {
      await callNested(n, "attach", { port: a.port }, [a.port]);
      const key = new MessageChannel();
      const opened = callNested(n, "open", { label: a.label, address: w.address, restoreHeight: a.restoreHeight, node: a.node, network: a.network, port: key.port2 }, [key.port2]);
      key.port1.postMessage({ privateSpendKey: w.privateSpendKey, address: w.address });
      key.port1.close();
      const r = (await opened) as { address: string; restoreHeight: number };
      return { handle, address: r.address, restoreHeight: r.restoreHeight };
    } catch (e) {
      endWallet(n, "wallet did not open");
      if (wallets.get(handle) === n) wallets.delete(handle);
      throw e;
    }
  },

  async closeWallet({ handle }: { handle: number }) {
    const n = wallets.get(handle);
    if (n) endWallet(n, "wallet closed");
    wallets.delete(handle);
    return { ok: true as const };
  },

  async signOrders({ index, domain, orders }: { index: number; domain: Eip712Domain; orders: OrderMessage[] }) {
    checkDomain(domain);
    const { account, salt } = signerOf(index);
    const signatures: Hex[] = [];
    for (const o of orders) {
      if (o.salt.toLowerCase() !== salt.toLowerCase()) throw new Error("order salt is not this route's salt");
      // M1: only SWEEP (2) and RESCUE (3) may ask for the whole balance; the signer never makes another such order.
      if (BigInt(o.amount) === MAX_UINT && o.kind !== 2 && o.kind !== 3) throw new Error("only a sweep or a rescue may take the whole balance");
      signatures.push(
        await account.signTypedData({
          domain: { ...domain, chainId: BigInt(domain.chainId) },
          types: ORDER_TYPES,
          primaryType: "Order",
          message: {
            salt: o.salt,
            index: o.index,
            kind: o.kind,
            token: o.token,
            recipient: o.recipient,
            amount: BigInt(o.amount),
            tokenOut: o.tokenOut,
            maxSlippageBps: o.maxSlippageBps,
            minOut: BigInt(o.minOut),
            notBefore: BigInt(o.notBefore),
            expiry: BigInt(o.expiry),
            relayerFee: BigInt(o.relayerFee),
          },
        }),
      );
    }
    return { signer: account.address, signatures };
  },

  async hopWallets({ index, pieces }: { index: number; pieces: number }) {
    if (!Number.isInteger(pieces) || pieces < 1 || pieces > MAX_HOP_PIECES) throw new Error("hop pieces out of range");
    return { addresses: Array.from({ length: pieces }, (_, j) => hopAccount(index, j).address as Hex) };
  },

  async signHopTx({ index, piece, tx }: { index: number; piece: number; tx: HopTx }) {
    if (!Number.isInteger(piece) || piece < 0 || piece >= MAX_HOP_PIECES) throw new Error("hop piece out of range");
    if (!/^0x[0-9a-fA-F]{40}$/.test(tx.to)) throw new Error("hop transfer needs a full 0x address");
    const account = hopAccount(index, piece);
    const raw = await account.signTransaction({
      type: "eip1559",
      chainId: tx.chainId,
      to: tx.to,
      value: BigInt(tx.value),
      nonce: tx.nonce,
      gas: BigInt(tx.gas),
      maxFeePerGas: BigInt(tx.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
    });
    return { from: account.address as Hex, raw };
  },

  async signInvalidate({ index, domain, salt, indices }: { index: number; domain: Eip712Domain; salt: Hex; indices: number[] }) {
    checkDomain(domain);
    const s = signerOf(index);
    if (salt.toLowerCase() !== s.salt.toLowerCase()) throw new Error("salt is not this route's salt");
    const signature = await s.account.signTypedData({
      domain: { ...domain, chainId: BigInt(domain.chainId) },
      types: INVALIDATE_TYPES,
      primaryType: "Invalidate",
      message: { salt, indices },
    });
    return { signature };
  },

  async checkSeed({ mnemonic, index, network, labels }: { mnemonic: string; index: number; network: MoneroNetwork; labels: MoneroLabel[] }) {
    return publicRoute(deriveRoute(masterSeedFromMnemonic(mnemonic), index, { network, labels }));
  },

  async sealRecords({ items }: { items: { id: string; json: string }[] }) {
    const key = await recordsKeyNow();
    return { items: await Promise.all(items.map(async (x) => ({ id: x.id, ...(await sealRecord(key, x.id, x.json)) }))) };
  },

  async openRecords({ items }: { items: ({ id: string } & SealedRecord)[] }) {
    const key = await recordsKeyNow();
    return { items: await Promise.all(items.map(async (x) => ({ id: x.id, json: await openRecord(key, x.id, x) }))) };
  },
};

self.onmessage = async (e: MessageEvent) => {
  const { id, cmd, args } = e.data || {};
  try {
    const h = handlers[cmd];
    if (!h) throw new Error("unknown command " + cmd);
    const result = await h((args ?? {}) as never);
    if (masterSeed && ACTIVITY.has(cmd)) touch();
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err as Error)?.message || err) });
  }
};

self.postMessage({ id: 0, ok: true, result: { ready: true } });
