/**
 * Messages between the page and the engine workers. Everything a page receives is public data, except the new seed's
 * words once, for the backup screen. Private keys move only worker to worker: the keystore starts each wallet worker
 * itself and hands it its spend key on a channel the page never holds.
 */
import type { MoneroLabel, MoneroNetwork, PublicRoute } from "./keys";
import type { SealedRecord } from "./records";

export type Hex = `0x${string}`;

export interface Eip712Domain {
  name: "Neroway";
  version: "1";
  chainId: number;
  verifyingContract: Hex;
}

/** field for field. Numbers travel as decimal strings. */
export interface OrderMessage {
  salt: Hex;
  index: number;
  kind: 0 | 1 | 2 | 3;
  token: Hex;
  recipient: Hex;
  amount: string;
  tokenOut: Hex;
  maxSlippageBps: number;
  minOut: string;
  notBefore: string;
  expiry: string;
  relayerFee: string;
}

/** A plain EIP-1559 ETH transfer; amounts are decimal strings in wei. */
export interface HopTx {
  chainId: number;
  to: Hex;
  value: string;
  nonce: number;
  gas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
}

export interface KeystoreStatus {
  hasSeed: boolean;
  unlocked: boolean;
}

export interface KeystoreApi {
  status(): KeystoreStatus;
  create(a: { password: string }): { mnemonic: string };
  restore(a: { mnemonic: string; password: string }): KeystoreStatus;
  unlock(a: { password: string }): KeystoreStatus;
  lock(): KeystoreStatus;
  forget(): KeystoreStatus;
  publicRoute(a: { index: number; network: MoneroNetwork; labels: MoneroLabel[] }): PublicRoute;
  /**
   * The user is still at work on something they started that runs longer than the auto-lock: re-arms the 15 minute
   * auto-lock. Called only while such a task runs: a read or send from earlier route wallets (SeedRecovery), or a route
   * of this browser with money in flight, which only the runner moves on (lib/app/inflight.ts, the mainnet trial 2026-12-15). A
   * locked keystore ignores it.
   */
  keepOpen(): KeystoreStatus;
  /**
   * Starts a wallet worker for one wallet of a route, nested in the keystore worker. The spend key goes
   * keystore to wallet on a channel the keystore owns; `port` becomes the page's control port to that wallet, which
   * accepts every WalletApi command but `open`. `wallet` is the wallet worker's file name from the engine manifest.
   */
  openWallet(a: { index: number; label: MoneroLabel; network: MoneroNetwork; restoreHeight: number; node: string; wallet: string; port: MessagePort }): {
    handle: number;
    address: string;
    restoreHeight: number;
  };
  /** Ends one wallet worker started by openWallet. */
  closeWallet(a: { handle: number }): { ok: true };
  signOrders(a: { index: number; domain: Eip712Domain; orders: OrderMessage[] }): { signer: Hex; signatures: Hex[] };
  signInvalidate(a: { index: number; domain: Eip712Domain; salt: Hex; indices: number[] }): { signature: Hex };
  /** Addresses of hop wallets 0 to pieces-1 of a route; public values only. */
  hopWallets(a: { index: number; pieces: number }): { addresses: Hex[] };
  /**
   * Signs a plain ETH transfer from hop wallet `piece`. The page sends it to an
   * exchange deposit address that both hosts confirmed, or to the address the user entered on recovery.
   */
  signHopTx(a: { index: number; piece: number; tx: HopTx }): { from: Hex; raw: Hex };
  /** Public values of a route for a seed given here and never stored (APP-6 check in the browser). */
  checkSeed(a: { mnemonic: string; index: number; network: MoneroNetwork; labels: MoneroLabel[] }): PublicRoute;
  /** Route records in and out of their at-rest encryption (engine/records.ts). Refused while locked. */
  sealRecords(a: { items: { id: string; json: string }[] }): { items: ({ id: string } & SealedRecord)[] };
  openRecords(a: { items: ({ id: string } & SealedRecord)[] }): { items: { id: string; json: string }[] };
}

export interface IncomingTx {
  hash: string;
  amount: string;
  confirmations: number;
  height: number | null;
}

export interface WalletStatus {
  label: string;
  address: string;
  height: number;
  daemonHeight: number;
  balance: string;
  unlocked: string;
  incoming: IncomingTx[];
  outgoing: { hash: string; amount: string; fee: string; confirmations: number }[];
}

export interface WalletApi {
  open(a: { label: MoneroLabel; address: string; restoreHeight: number; node: string; network: MoneroNetwork; port: MessagePort }): {
    address: string;
    restoreHeight: number;
  };
  daemonHeight(a: { node: string }): { height: number };
  sync(): { height: number; ms: number };
  status(): WalletStatus;
  /** One transaction to several addresses with exact amounts. Refused below `minConfirmations`. */
  split(a: { outputs: { address: string; amount: string }[]; minConfirmations: number }): { hash: string; fee: string };
  /** Sends the whole unlocked balance to one address. Refused below `minConfirmations`. */
  sweep(a: { address: string; minConfirmations: number }): { hashes: string[]; amount: string; fee: string };
  close(): { ok: true };
}

export type Request<A> = { [K in keyof A]: { id: number; cmd: K; args: A[K] extends (a: infer P) => unknown ? P : undefined } }[keyof A];
export type Response = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string } | { id: -1; event: string; data: unknown };

/** No incoming output may be spent before this many confirmations, whatever the page asks. */
export const MIN_CONFIRMATIONS = 10;

/** Shortest vault password the keystore accepts. */
export const MIN_PASSWORD = 12;

/**
 * Keystore commands that count as the user's activity and re-arm the 15 minute auto-lock. Status reads,
 * public values, record reads and wallet starts run on the runner's timer and never keep the seed open; the runner
 * sends keepOpen only while a route has money in flight (lib/app/inflight.ts).
 */
export const KEYSTORE_ACTIVITY: readonly (keyof KeystoreApi)[] = ["create", "restore", "unlock", "signOrders", "signInvalidate", "signHopTx", "keepOpen"];
