/**
 * Route key derivation, ported from the early browser spike without any change of rule. The published vectors are reproduced by `keys.test.ts`.
 *
 *   master seed  = BIP-39 seed (64 bytes) of a 24-word English mnemonic, empty passphrase
 *   k_i          = HKDF-SHA256(IKM = master seed, salt = none, info = "neroway/v1/route/" || uint32_be(i), L = 32)
 *   Monero spend = sc_reduce32(keccak256(ascii(label) || k_i)), label in W1, W2a, W2b, W2c, W2d
 *   Monero view  = sc_reduce32(keccak256(spend))
 *   EVM signer   = keccak256("EVM" || k_i) mod n(secp256k1)
 *   route salt   = keccak256("SALT" || k_i)
 *   hop wallet   = keccak256("HOPA" || k_i || uint16_be(j)) mod n(secp256k1), leg A piece j ("HOPB" reserved)
 *
 * Runs only inside the keystore worker. It holds secrets in local variables and returns them to its caller; it never
 * logs, stores or sends anything.
 */
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex, hexToBytes, concatBytes, utf8ToBytes } from "@noble/hashes/utils";
import { ed25519 } from "@noble/curves/ed25519";
import { secp256k1 } from "@noble/curves/secp256k1";
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic, mnemonicToEntropy, entropyToMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";

export const ROUTE_INFO_PREFIX = "neroway/v1/route/";
export const MONERO_LABELS = ["W1", "W2a", "W2b", "W2c", "W2d"] as const;
export type MoneroLabel = (typeof MONERO_LABELS)[number];
export const MAX_ROUTE_INDEX = 0xffffffff;

export type MoneroNetwork = "mainnet" | "stagenet";
export const NETWORK_BYTE: Record<MoneroNetwork, number> = { mainnet: 18, stagenet: 24 };

const L = ed25519.CURVE.n;
const N_SECP = secp256k1.CURVE.n;

// ---------- seed ----------

export function newMnemonic(): string {
  return generateMnemonic(wordlist, 256);
}

export function normalizeMnemonic(mnemonic: string): string {
  const m = mnemonic.trim().toLowerCase().split(/\s+/).join(" ");
  if (m.split(" ").length !== 24) throw new Error("The seed has 24 words.");
  if (!validateMnemonic(m, wordlist)) throw new Error("This seed does not check out. Look for a mistyped word.");
  return m;
}

export function masterSeedFromMnemonic(mnemonic: string): Uint8Array {
  return mnemonicToSeedSync(normalizeMnemonic(mnemonic), "");
}

export function entropyOf(mnemonic: string): Uint8Array {
  return mnemonicToEntropy(normalizeMnemonic(mnemonic), wordlist);
}

export function mnemonicOf(entropy: Uint8Array): string {
  return entropyToMnemonic(entropy, wordlist);
}

// ---------- per route ----------

export function routeInfo(i: number): Uint8Array {
  if (!Number.isInteger(i) || i < 0 || i > MAX_ROUTE_INDEX) throw new Error("route index out of range");
  const idx = new Uint8Array(4);
  new DataView(idx.buffer).setUint32(0, i, false);
  return concatBytes(utf8ToBytes(ROUTE_INFO_PREFIX), idx);
}

export function routeKey(masterSeed: Uint8Array, i: number): Uint8Array {
  if (!(masterSeed instanceof Uint8Array) || masterSeed.length !== 64) throw new Error("master seed must be 64 bytes");
  return hkdf(sha256, masterSeed, undefined, routeInfo(i), 32);
}

// ---------- Monero ----------

function bytesToNumberLE(b: Uint8Array): bigint {
  let n = 0n;
  for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]);
  return n;
}

function numberToBytesLE(n: bigint, len: number): Uint8Array {
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

export function scReduce32(b32: Uint8Array): Uint8Array {
  if (b32.length !== 32) throw new Error("sc_reduce32 takes 32 bytes");
  return numberToBytesLE(bytesToNumberLE(b32) % L, 32);
}

function scalarToPoint(sk: Uint8Array): Uint8Array {
  const s = bytesToNumberLE(sk);
  if (s === 0n || s >= L) throw new Error("invalid scalar");
  return ed25519.ExtendedPoint.BASE.multiply(s).toRawBytes();
}

export function moneroSpendKey(k: Uint8Array, label: MoneroLabel): Uint8Array {
  if (!MONERO_LABELS.includes(label)) throw new Error("unknown wallet label " + label);
  const sk = scReduce32(keccak_256(concatBytes(utf8ToBytes(label), k)));
  if (bytesToNumberLE(sk) === 0n) throw new Error("zero spend key");
  return sk;
}

export function moneroViewKey(spendKey: Uint8Array): Uint8Array {
  const vk = scReduce32(keccak_256(spendKey));
  if (bytesToNumberLE(vk) === 0n) throw new Error("zero view key");
  return vk;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ENC_BLOCK_SIZES = [0, 2, 3, 5, 6, 7, 9, 10, 11];

function b58EncodeBlock(block: Uint8Array): string {
  let num = 0n;
  for (const byte of block) num = (num << 8n) | BigInt(byte);
  const size = ENC_BLOCK_SIZES[block.length];
  const out = new Array<string>(size).fill(B58[0]);
  for (let i = size - 1; i >= 0; i--) {
    out[i] = B58[Number(num % 58n)];
    num /= 58n;
  }
  return out.join("");
}

export function moneroBase58(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8) s += b58EncodeBlock(bytes.subarray(i, Math.min(i + 8, bytes.length)));
  return s;
}

export function moneroAddress(pubSpend: Uint8Array, pubView: Uint8Array, network: MoneroNetwork): string {
  const nb = NETWORK_BYTE[network];
  if (nb === undefined) throw new Error("unknown network " + network);
  const body = concatBytes(new Uint8Array([nb]), pubSpend, pubView);
  const checksum = keccak_256(body).subarray(0, 4);
  return moneroBase58(concatBytes(body, checksum));
}

export interface MoneroKeys {
  label: MoneroLabel;
  privateSpendKey: string;
  privateViewKey: string;
  publicSpendKey: string;
  publicViewKey: string;
  address: string;
}

export function moneroWallet(k: Uint8Array, label: MoneroLabel, network: MoneroNetwork): MoneroKeys {
  const spend = moneroSpendKey(k, label);
  const view = moneroViewKey(spend);
  const pubSpend = scalarToPoint(spend);
  const pubView = scalarToPoint(view);
  return {
    label,
    privateSpendKey: bytesToHex(spend),
    privateViewKey: bytesToHex(view),
    publicSpendKey: bytesToHex(pubSpend),
    publicViewKey: bytesToHex(pubView),
    address: moneroAddress(pubSpend, pubView, network),
  };
}

// ---------- EVM signer and salt ----------

/** keccak256(preimage) mod n(secp256k1) as a private key; zero is refused. */
function secpKey(preimage: Uint8Array, what: string): Uint8Array {
  const d = BigInt("0x" + bytesToHex(keccak_256(preimage))) % N_SECP;
  if (d === 0n) throw new Error(`zero ${what} key`);
  return hexToBytes(d.toString(16).padStart(64, "0"));
}

export function evmSignerKey(k: Uint8Array): Uint8Array {
  return secpKey(concatBytes(utf8ToBytes("EVM"), k), "EVM");
}

/**
 * The hop wallet of leg A piece `j` on the hop chain: it receives the hop provider's payout and forwards it
 * to the exchange. One wallet per piece; `j` is a uint16.
 */
export function hopAKey(k: Uint8Array, j: number): Uint8Array {
  if (!Number.isInteger(j) || j < 0 || j > 0xffff) throw new Error("hop piece out of range");
  return secpKey(concatBytes(utf8ToBytes("HOPA"), k, new Uint8Array([j >> 8, j & 0xff])), "hop");
}

export function evmAddress(priv: Uint8Array): `0x${string}` {
  const pub = secp256k1.getPublicKey(priv, false).subarray(1);
  const addr = bytesToHex(keccak_256(pub).subarray(12));
  const h = bytesToHex(keccak_256(utf8ToBytes(addr)));
  let out = "0x";
  for (let i = 0; i < 40; i++) out += parseInt(h[i], 16) >= 8 ? addr[i].toUpperCase() : addr[i];
  return out as `0x${string}`;
}

export function routeSalt(k: Uint8Array): Uint8Array {
  return keccak_256(concatBytes(utf8ToBytes("SALT"), k));
}

// ---------- one route ----------

export interface DerivedRoute {
  index: number;
  routeKey: string;
  routeSalt: `0x${string}`;
  evm: { privateKey: `0x${string}`; publicKeyCompressed: `0x${string}`; address: `0x${string}` };
  monero: Partial<Record<MoneroLabel, MoneroKeys>>;
}

export function deriveRoute(
  masterSeed: Uint8Array,
  i: number,
  { network = "stagenet", labels = ["W1", "W2a", "W2b"] }: { network?: MoneroNetwork; labels?: readonly MoneroLabel[] } = {},
): DerivedRoute {
  const k = routeKey(masterSeed, i);
  const evmPriv = evmSignerKey(k);
  const evmPub = secp256k1.getPublicKey(evmPriv, true);
  return {
    index: i,
    routeKey: bytesToHex(k),
    routeSalt: ("0x" + bytesToHex(routeSalt(k))) as `0x${string}`,
    evm: {
      privateKey: ("0x" + bytesToHex(evmPriv)) as `0x${string}`,
      publicKeyCompressed: ("0x" + bytesToHex(evmPub)) as `0x${string}`,
      address: evmAddress(evmPriv),
    },
    monero: Object.fromEntries(labels.map((l) => [l, moneroWallet(k, l, network)])),
  };
}

/** Public part of a route: no private material at all. This is all the page ever receives. */
export interface PublicRoute {
  index: number;
  routeSalt: `0x${string}`;
  signer: `0x${string}`;
  monero: Partial<Record<MoneroLabel, { address: string; publicSpendKey: string; publicViewKey: string }>>;
}

export function publicRoute(route: DerivedRoute): PublicRoute {
  return {
    index: route.index,
    routeSalt: route.routeSalt,
    signer: route.evm.address,
    monero: Object.fromEntries(
      Object.entries(route.monero).map(([l, w]) => [l, { address: w!.address, publicSpendKey: w!.publicSpendKey, publicViewKey: w!.publicViewKey }]),
    ),
  };
}

export { bytesToHex, hexToBytes };
