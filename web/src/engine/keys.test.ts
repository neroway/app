// APP-6: the published vectors reproduce from the mnemonic alone. Run: node --test src/engine/keys.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deriveRoute, evmAddress, hopAKey, hexToBytes, masterSeedFromMnemonic, MONERO_LABELS, bytesToHex, entropyOf, mnemonicOf, routeInfo, routeKey } from "./keys.ts";

// The APP-6 vectors (vectors/route-keys.json), written by an independent implementation.
const file = JSON.parse(readFileSync(new URL("../../../vectors/route-keys.json", import.meta.url), "utf8"));

test("20 published vectors reproduce", () => {
  assert.equal(file.vectors.length, 20);
  for (const v of file.vectors) {
    const seed = masterSeedFromMnemonic(v.mnemonic);
    assert.equal(bytesToHex(seed), v.masterSeed);
    assert.equal(bytesToHex(routeInfo(v.index)), v.info);
    for (const network of ["stagenet", "mainnet"] as const) {
      const r = deriveRoute(seed, v.index, { network, labels: MONERO_LABELS });
      assert.equal(r.routeKey, v.routeKey);
      assert.equal(r.routeSalt, v.routeSalt);
      assert.equal(r.evm.privateKey, v.evm.privateKey);
      assert.equal(r.evm.publicKeyCompressed, v.evm.publicKeyCompressed);
      assert.equal(r.evm.address, v.evm.address);
      for (const l of MONERO_LABELS) {
        const w = r.monero[l]!;
        const e = v.monero[l];
        assert.equal(w.privateSpendKey, e.privateSpendKey);
        assert.equal(w.privateViewKey, e.privateViewKey);
        assert.equal(w.publicSpendKey, e.publicSpendKey);
        assert.equal(w.publicViewKey, e.publicViewKey);
        assert.equal(w.address, network === "stagenet" ? e.stagenetAddress : e.mainnetAddress);
      }
    }
  }
});

test("restore from text with extra whitespace and capitals", () => {
  const v = file.vectors[5];
  const messy = "  " + v.mnemonic.toUpperCase().split(" ").join(" \n\t ") + "  ";
  assert.equal(bytesToHex(masterSeedFromMnemonic(messy)), v.masterSeed);
});

test("entropy round trip keeps the seed", () => {
  for (const v of file.vectors.filter((_: unknown, i: number) => i % 5 === 0)) {
    assert.equal(mnemonicOf(entropyOf(v.mnemonic)), v.mnemonic);
  }
});

test("bad seeds are refused", () => {
  const v = file.vectors[0];
  assert.throws(() => masterSeedFromMnemonic(v.mnemonic.split(" ").slice(0, 23).join(" ")));
  assert.throws(() => masterSeedFromMnemonic(v.mnemonic.replace(/art$/, "abandon")));
  assert.throws(() => routeInfo(-1));
  assert.throws(() => routeInfo(2 ** 32));
});

/*
 * Hop wallet keys of leg A, from the same vectors file. Expected shape per vector:
 *   "hopA": [{ "piece": 0, "privateKey": "0x…", "address": "0x…" }, …]
 */
test("HOPA hop wallet keys reproduce the APP-6 vectors", () => {
  const withHop = file.vectors.filter((v: { hopA?: unknown }) => Array.isArray(v.hopA));
  assert.ok(withHop.length > 0, "no hopA vectors in vectors/route-keys.json");
  for (const v of withHop) {
    const k = routeKey(masterSeedFromMnemonic(v.mnemonic), v.index);
    for (const h of v.hopA as { piece: number; privateKey: string; address: string }[]) {
      const priv = hopAKey(k, h.piece);
      assert.equal("0x" + bytesToHex(priv), h.privateKey);
      assert.equal(evmAddress(priv), h.address);
    }
  }
});

test("HOPA keys are distinct per piece and from the route signer; pieces outside uint16 are refused", () => {
  const v = file.vectors[0];
  const k = hexToBytes(v.routeKey);
  const keys = [0, 1, 2, 0xffff].map((j) => bytesToHex(hopAKey(k, j)));
  assert.equal(new Set([...keys, v.evm.privateKey.slice(2)]).size, 5);
  assert.throws(() => hopAKey(k, -1));
  assert.throws(() => hopAKey(k, 0x10000));
  assert.throws(() => hopAKey(k, 1.5));
});
