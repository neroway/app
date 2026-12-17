// escrow pins, and the Receiver computed by CREATE2 instead of read from a runtime-named RPC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, toHex } from "viem";
import { checkEscrow, pinFor, receiverLocal, type Pins } from "./pins.ts";

// RouteEscrow and Receiver implementation on chain 46630 (deployments/46630.json); expected values read from
// receiverOf on that chain on 2026-12-13.
const ESCROW = "0x8B9D19f137dB58f7b00F39B63c85A64D48443A32";
const IMPL = "0x62E9620f1B23d320Af7976Ba95AfB9f20C3260E3";
const PINS: Pins = { "46630": { escrow: ESCROW, receiverImplementation: IMPL } };

test("L7 the local Receiver equals receiverOf on chain", () => {
  assert.equal(receiverLocal(ESCROW, IMPL, keccak256(toHex("a"))), "0x24B6c754F31481C95Fc76962bDf5962439c32677");
  assert.equal(receiverLocal(ESCROW, IMPL, keccak256(toHex("b"))), "0xB37A15Ad7a22939f31d49e28DB46e634f327bCD2");
  assert.equal(receiverLocal(ESCROW, IMPL, keccak256(toHex("neroway"))), "0x7220BeA164c7246275E572208a199d5D06C64703");
});

test("L7 a pinned build refuses another escrow and an unpinned chain; a build without pins allows both", () => {
  assert.equal(checkEscrow(46630, ESCROW.toLowerCase() as `0x${string}`, PINS)?.escrow, ESCROW);
  assert.throws(() => checkEscrow(46630, "0x1111111111111111111111111111111111111111", PINS), /escrow its build does not know/);
  assert.throws(() => pinFor(4663, PINS), /not part of this site's build/);
  assert.equal(checkEscrow(4663, "0x1111111111111111111111111111111111111111", {}), null);
});
