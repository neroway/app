// route records at rest are sealed under a key from the seed and bound to their id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openRecord, recordsKey, sealRecord } from "./records.ts";
import { masterSeedFromMnemonic } from "./keys.ts";

const SEED_A = masterSeedFromMnemonic("abandon ".repeat(23) + "art");
const SEED_B = masterSeedFromMnemonic("zoo ".repeat(23) + "vote");
const RECORD = JSON.stringify({ id: "r3", source: { address: "0x1111111111111111111111111111111111111111" }, monero: { W1: "5BsecretW1" }, legA: { orderId: "ord-77" } });

test("M6 a sealed record holds none of its fields in clear and opens with the same seed", async () => {
  const key = await recordsKey(SEED_A);
  const sealed = await sealRecord(key, "r3", RECORD);
  const blob = Buffer.from(sealed.ct).toString("latin1");
  for (const needle of ["0x1111", "5BsecretW1", "ord-77", "source"]) assert.ok(!blob.includes(needle), needle);
  assert.equal(await openRecord(await recordsKey(SEED_A), "r3", sealed), RECORD);
});

test("M6 another seed, another record id or a changed byte does not open it", async () => {
  const key = await recordsKey(SEED_A);
  const sealed = await sealRecord(key, "r3", RECORD);
  await assert.rejects(openRecord(await recordsKey(SEED_B), "r3", sealed));
  await assert.rejects(openRecord(key, "r4", sealed));
  const bad = { iv: sealed.iv, ct: Uint8Array.from(sealed.ct) };
  bad.ct[0] ^= 1;
  await assert.rejects(openRecord(key, "r3", bad));
});
