// the restore gap scan and the date-to-height rule of the recovery screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gapScan, heightFor, recoveryRange } from "./recover.ts";

test("H4 gap scan finds used indices across gaps shorter than the limit and stops after 5 unused", async () => {
  const used = new Set([0, 1, 4, 9]);
  const asked: number[] = [];
  const found = await gapScan(async (i) => (asked.push(i), used.has(i)));
  assert.deepEqual(found, [0, 1, 4, 9]);
  assert.equal(Math.max(...asked), 14);
});

test("H4 gap scan of a fresh seed reads 5 indices and finds none", async () => {
  let n = 0;
  assert.deepEqual(await gapScan(async () => (n++, false)), []);
  assert.equal(n, 5);
});

test("H4 a gap of 5 hides a later route, as the spec's limit says", async () => {
  assert.deepEqual(await gapScan(async (i) => i === 0 || i === 6), [0]);
});

test("H4 a date becomes a restore height one day of blocks earlier", () => {
  const now = Date.UTC(2026, 11, 13);
  assert.equal(heightFor(now - 86_400_000, 3_827_000, now), 3_827_000 - 720 - 720);
  assert.equal(heightFor(now + 5_000, 3_827_000, now), 3_827_000 - 720);
  assert.equal(heightFor(0, 1000, now), 1);
});

test("H4 the recovery screen reads indices 0 to the highest found plus 5", () => {
  assert.deepEqual(recoveryRange([0, 1, 4]), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(recoveryRange([]), [0, 1, 2, 3, 4]);
});
