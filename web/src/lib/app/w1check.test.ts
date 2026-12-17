// the pre-sign W1 check over the last two days.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeChecker, w1Used } from "./w1check.ts";

test("H3 a W1 that received or sent is used", () => {
  assert.equal(w1Used({ incoming: [], outgoing: [] }), false);
  assert.equal(w1Used({ incoming: [{}], outgoing: [] }), true);
  assert.equal(w1Used({ incoming: [], outgoing: [{}] }), true);
});

test("H3 signing joins the check started while the builder was open (one read per index)", async () => {
  let reads = 0;
  let release!: (v: boolean) => void;
  const check = makeChecker(() => (reads++, new Promise<boolean>((r) => (release = r))));
  const warm = check(3);
  const atSign = check(3);
  let settled = false;
  void atSign.then(() => (settled = true));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(settled, false, "signing must not go on while the check runs");
  release(false);
  assert.equal(await atSign, false);
  assert.equal(await warm, false);
  assert.equal(reads, 1);
});

test("H3 a failed check is read again; a result expires with the window", async () => {
  let t = 0;
  let reads = 0;
  let fail = true;
  const check = makeChecker(async () => {
    reads++;
    if (fail) throw new Error("node down");
    return true;
  }, 1000, () => t);
  await assert.rejects(check(1));
  fail = false;
  assert.equal(await check(1), true);
  assert.equal(await check(1), true);
  assert.equal(reads, 2);
  t = 2000;
  await check(1);
  assert.equal(reads, 3);
});
