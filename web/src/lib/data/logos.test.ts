import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ASSETS } from "./index.ts";
import { LOGOS } from "./logos.ts";

const pub = (p: string) => new URL(`../../../public${p}`, import.meta.url);

test("every listed asset has its mark, and every mark file exists (no placeholder listing)", () => {
  for (const a of ASSETS) assert.ok(LOGOS[a.symbol], `no mark for ${a.symbol}`);
  for (const [sym, p] of Object.entries(LOGOS)) assert.ok(existsSync(pub(p)), `${sym}: ${p} missing`);
});

test("every token the live runtime file lists has its mark", () => {
  const rt = JSON.parse(readFileSync(pub("/runtime/neroway.json"), "utf8")) as { chains: { tokens: { symbol: string }[] }[] };
  for (const c of rt.chains) for (const t of c.tokens) assert.ok(LOGOS[t.symbol], `no mark for ${t.symbol}`);
});
