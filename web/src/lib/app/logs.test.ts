import { test } from "node:test";
import assert from "node:assert/strict";
import { scanRange } from "./logs.ts";

// A fake RPC that refuses ranges wider than `limit` and returns one item per block that is a multiple of 1000.
function rpc(limit: bigint) {
  const calls: [bigint, bigint][] = [];
  const fetch = async (f: bigint, t: bigint) => {
    calls.push([f, t]);
    if (t - f + 1n > limit) throw Object.assign(new Error("block range exceeds maximum " + limit), { code: -32602 });
    const out: bigint[] = [];
    for (let b = ((f + 999n) / 1000n) * 1000n; b <= t; b += 1000n) out.push(b);
    return out;
  };
  return { fetch, calls };
}

test("covers the whole range in spans and returns to + 1", async () => {
  const r = rpc(10_000n);
  const { items, next } = await scanRange(r.fetch, 1n, 35_000n, { span: 10_000n, maxCalls: 10 });
  assert.equal(next, 35_001n);
  assert.deepEqual(items, Array.from({ length: 35 }, (_, i) => BigInt((i + 1) * 1000)));
  assert.equal(r.calls.length, 4);
});

test("halves the span when the RPC refuses it, and loses nothing", async () => {
  const r = rpc(3_000n);
  const { items, next } = await scanRange(r.fetch, 0n, 20_000n, { span: 10_000n, maxCalls: 50 });
  assert.equal(next, 20_001n);
  assert.equal(items.length, 21);
  assert.ok(r.calls.every(([f, t]) => t >= f));
});

test("stops at the call budget and hands back the cursor", async () => {
  const r = rpc(10_000n);
  const first = await scanRange(r.fetch, 0n, 100_000n, { span: 10_000n, maxCalls: 3 });
  assert.equal(first.next, 30_000n);
  const rest = await scanRange(r.fetch, first.next, 100_000n, { span: 10_000n, maxCalls: 20 });
  assert.equal(rest.next, 100_001n);
  assert.equal(first.items.length + rest.items.length, 101);
});

test("other errors are thrown, not retried", async () => {
  await assert.rejects(scanRange(async () => { throw new Error("connection reset"); }, 0n, 10n), /connection reset/);
});
