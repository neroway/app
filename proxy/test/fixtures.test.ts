/**
 * Recorded live records (2026-12-14, `scripts/orders-check.ts`): one unpaid order per provider, opened through the
 * deployed host A and confirmed on host B. Each provider's raw status record is replayed through its adapter, which
 * must give back the order host A returned, field for field.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ChangeNow } from "../src/adapters/changenow.ts";
import { Exolix } from "../src/adapters/exolix.ts";
import { OneClick } from "../src/adapters/oneclick.ts";
import type { Adapter } from "../src/types.ts";

const load = (p: string) => JSON.parse(readFileSync(new URL(`./fixtures/live-2026-12-14-${p}.json`, import.meta.url), "utf8"));
const replay = (raw: unknown) => ({ fetch: async () => new Response(JSON.stringify(raw), { status: 200 }), timeoutMs: 1000 });
const FIELDS = ["orderId", "provider", "from", "to", "depositAddress", "depositAmount", "payout", "refund"] as const;

for (const [p, make] of [
  ["changenow", (raw: unknown) => new ChangeNow(replay(raw), "k", 40)],
  ["exolix", (raw: unknown) => new Exolix(replay(raw), null, 30)],
  ["oneclick", (raw: unknown) => new OneClick(replay(raw), null, 10n ** 14n)],
] as [string, (raw: unknown) => Adapter][]) {
  test(`live ${p} record maps to the order host A returned`, async () => {
    const f = load(p);
    const o = await make(f.raw).status(f.order.orderId.slice(3));
    assert.ok(o);
    for (const k of FIELDS) assert.equal(o[k], f.order[k], k);
    assert.equal(o.depositAmount, f.request.amount, "the provider kept the amount exactly");
    assert.equal(o.status, "waiting");
  });
}
