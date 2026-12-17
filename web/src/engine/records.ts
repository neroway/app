/**
 * Route records at rest: AES-GCM under a key derived from the master seed with HKDF-SHA256, so the
 * profile files of a browser hold no source, destination, wallet address or order id in clear. The record id is the
 * additional data, so one record's ciphertext cannot stand in for another's. WebCrypto only: the keystore worker uses
 * it, and the walks use it in Node to read what a walk's browser stored.
 */
const enc = (s: string) => new TextEncoder().encode(s);
const SALT = enc("neroway/v1/records/salt");
const INFO = enc("neroway/v1/records");
const aad = (id: string) => enc(`neroway/v1/record/${id}`);

export interface SealedRecord {
  iv: Uint8Array;
  ct: Uint8Array;
}

export async function recordsKey(masterSeed: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", masterSeed as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: SALT, info: INFO }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function sealRecord(key: CryptoKey, id: string, json: string): Promise<SealedRecord> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(id) }, key, enc(json)));
  return { iv, ct };
}

export async function openRecord(key: CryptoKey, id: string, sealed: SealedRecord): Promise<string> {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv as BufferSource, additionalData: aad(id) }, key, sealed.ct as BufferSource);
  return new TextDecoder().decode(pt);
}
