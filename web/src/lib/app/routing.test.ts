import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOP, ORDER_WEI_STEP, bestOption, forwardPlan, forwardWei, hopPaid, orderAmount, legOptions, pieceCount, planLeg, routeCost, splitPieces, walletSendFees, type LegQuote, type QuoteFn, hopForwardFee } from "./routing.ts";

/*
 * One case per row of the provider comparison tables (2026-12-13), fed with the quotes
 * recorded in that run (fixtures/providers-2026-12-13: run3 for $50 to $5,000, run4 for $25,000 and $100,000).
 */
type Rec = {
  kind: string;
  chain?: number;
  via?: number;
  dir: "ETH->XMR" | "XMR->ETH";
  usd: number;
  provider: string;
  out: number | null;
  hopOut?: number;
  providerOut?: number;
  min?: number | null;
  max?: number | null;
};
const DIR = join(import.meta.dirname, "fixtures", "providers-2026-12-13");
const RECS: Rec[] = ["run3.jsonl", "run4.jsonl"].flatMap((f) =>
  readFileSync(join(DIR, f), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Rec)
    .filter((r) => r.kind !== "reference"),
);
const ID: Record<string, string> = { "ChangeNOW float": "changenow", "Exolix float": "exolix", "Exolix fixed": "exolix-fixed", "Godex float": "godex", "Godex fixed": "godex-fixed" };
const PROVIDERS = ["changenow", "exolix", "exolix-fixed", "godex", "godex-fixed"];
/** Fixture amounts to smallest units (1e-9 precision is far below every difference compared here). */
const units = (x: number, decimals: number) => BigInt(Math.round(x * 1e9)) * 10n ** BigInt(decimals - 9);
const ethW = (x: number) => units(x, 18);
const xmrP = (x: number) => units(x, 12);
const q = (amountOut: bigint, min = 0n, max = 0n): LegQuote => ({ amountOut, min, max });
/** A recorded min or max, in the input asset's units; 0 when the provider named none. */
const lim = (x: number | null | undefined, f: (n: number) => bigint) => (typeof x === "number" && x > 0 ? f(x) : 0n);

/** A quote function that answers from the recorded readings of one table row, with each provider's min and max. */
function recorded(chain: number, dir: "in" | "out", usd: number): QuoteFn {
  const d = dir === "in" ? "ETH->XMR" : "XMR->ETH";
  const rows = RECS.filter((r) => r.dir === d && r.usd === usd);
  const inUnits = dir === "in" ? ethW : xmrP;
  return async (provider, from, to) => {
    const hopStep = provider === HOP.provider;
    if (!hopStep && (from === `eth@${chain}` || to === `eth@${chain}`)) {
      const r = rows.find((x) => x.kind === "direct" && x.chain === chain && ID[x.provider] === provider);
      return r && r.out !== null ? q(dir === "in" ? xmrP(r.out) : ethW(r.out), lim(r.min, inUnits), lim(r.max, inUnits)) : null;
    }
    // Only leg A reaches the hop chain; the recorded hop rows of leg B stay unused.
    if (dir === "out") return null;
    const hops = rows.filter((x) => x.kind === "hop-route" && x.via === HOP.via);
    if (hopStep) {
      const r = hops.find((x) => typeof x.hopOut === "number");
      return r ? q(ethW(r.hopOut!)) : null;
    }
    const r = hops.find((x) => ID[x.provider] === provider);
    return r && r.out !== null ? q(xmrP(r.out), lim(r.min, ethW), lim(r.max, ethW)) : null;
  };
}

const ROWS: { table: string; chain: number; dir: "in" | "out"; usd: number; kind: "direct" | "hop"; provider: string }[] = [
  // Arbitrum 42161 and Base 8453
  { table: "42161/8453", chain: 42161, dir: "in", usd: 50, kind: "direct", provider: "exolix" },
  { table: "42161/8453", chain: 42161, dir: "in", usd: 500, kind: "direct", provider: "exolix" },
  { table: "42161/8453", chain: 42161, dir: "in", usd: 5000, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 42161, dir: "out", usd: 50, kind: "direct", provider: "exolix" },
  { table: "42161/8453", chain: 42161, dir: "out", usd: 500, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 42161, dir: "out", usd: 5000, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 8453, dir: "in", usd: 50, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 8453, dir: "in", usd: 500, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 8453, dir: "in", usd: 5000, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 8453, dir: "out", usd: 50, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 8453, dir: "out", usd: 500, kind: "direct", provider: "changenow" },
  { table: "42161/8453", chain: 8453, dir: "out", usd: 5000, kind: "direct", provider: "changenow" },
  // Robinhood Chain 4663: ChangeNOW direct against a provider on 42161 plus the hop
  { table: "4663", chain: 4663, dir: "in", usd: 50, kind: "hop", provider: "exolix" },
  { table: "4663", chain: 4663, dir: "in", usd: 500, kind: "hop", provider: "exolix" },
  { table: "4663", chain: 4663, dir: "in", usd: 5000, kind: "direct", provider: "changenow" },
  // Leg B takes no hop in v1: at $50 the recorded hop delivered more (Exolix on 42161), the payout goes direct.
  { table: "4663", chain: 4663, dir: "out", usd: 50, kind: "direct", provider: "changenow" },
  { table: "4663", chain: 4663, dir: "out", usd: 500, kind: "direct", provider: "changenow" },
  { table: "4663", chain: 4663, dir: "out", usd: 5000, kind: "direct", provider: "changenow" },
  // Large legs, $25,000 and $100,000
  { table: "large", chain: 4663, dir: "in", usd: 25000, kind: "direct", provider: "changenow" },
  { table: "large", chain: 4663, dir: "in", usd: 100000, kind: "direct", provider: "changenow" },
  { table: "large", chain: 4663, dir: "out", usd: 25000, kind: "direct", provider: "changenow" },
  { table: "large", chain: 4663, dir: "out", usd: 100000, kind: "direct", provider: "changenow" },
  { table: "large", chain: 42161, dir: "in", usd: 25000, kind: "direct", provider: "exolix" },
  { table: "large", chain: 42161, dir: "in", usd: 100000, kind: "direct", provider: "exolix" },
  { table: "large", chain: 42161, dir: "out", usd: 25000, kind: "direct", provider: "exolix" },
  { table: "large", chain: 42161, dir: "out", usd: 100000, kind: "direct", provider: "exolix" },
  { table: "large", chain: 8453, dir: "in", usd: 25000, kind: "direct", provider: "changenow" },
  { table: "large", chain: 8453, dir: "in", usd: 100000, kind: "direct", provider: "godex" },
  { table: "large", chain: 8453, dir: "out", usd: 25000, kind: "direct", provider: "changenow" },
  { table: "large", chain: 8453, dir: "out", usd: 100000, kind: "direct", provider: "changenow" },
];

for (const row of ROWS) {
  const label = `${row.table}: ${row.dir === "in" ? `ETH ${row.chain} to XMR` : `XMR to ETH ${row.chain}`} at $${row.usd} takes ${row.kind} ${row.provider}`;
  test(label, async () => {
    const d = row.dir === "in" ? "ETH->XMR" : "XMR->ETH";
    const any = RECS.find((r) => r.dir === d && r.usd === row.usd && (r as { amountIn?: number }).amountIn);
    const amountIn = row.dir === "in" ? ethW((any as unknown as { amountIn: number }).amountIn) : xmrP((any as unknown as { amountIn: number }).amountIn);
    const quote = recorded(row.chain, row.dir, row.usd);
    const { best, options } = await planLeg({ dir: row.dir, chainId: row.chain, amountIn, usdIn: row.usd, providers: PROVIDERS, hop: HOP }, quote);
    assert.ok(best, "some option is served");
    assert.equal(`${best.kind} ${best.provider}`, `${row.kind} ${row.provider}`, options.map((o) => `${o.kind} ${o.provider} ${o.delivered}`).join("; "));
    for (const o of options) assert.ok(o.delivered <= best.delivered);
  });
}

const linear =
  (rates: Record<string, number>, limits: Record<string, { min?: bigint; max?: bigint }> = {}): QuoteFn =>
  async (provider, _from, _to, amount) => {
    if (!(provider in rates)) return null;
    const l = limits[provider] ?? {};
    return { amountOut: (amount * BigInt(Math.round(rates[provider] * 1e6))) / 1_000_000n, min: l.min ?? 0n, max: l.max ?? 0n };
  };

/** As on mainnet: only ChangeNOW and the hop provider serve Robinhood Chain itself; the others serve the hop chain. */
const rhOnly =
  (inner: QuoteFn): QuoteFn =>
  async (p, f, t, a) =>
    p !== "changenow" && p !== HOP.provider && (f === "eth@4663" || t === "eth@4663") ? null : inner(p, f, t, a);

test("a $25,000 leg through the hop goes in three pieces, each within the hop's maximum", async () => {
  const amountIn = 10n ** 18n * 17n; // about $25,000 at $1,480
  const hopMax = (amountIn * 10_000n) / 25_000n + 10n ** 15n;
  const quote = rhOnly(linear({ oneclick: 0.9968, exolix: 4.3, changenow: 4.18 }, { oneclick: { max: hopMax } }));
  const { best, options } = await planLeg({ dir: "in", chainId: 4663, amountIn, usdIn: 25_000, providers: ["changenow", "exolix"], hop: HOP }, quote);
  assert.equal(pieceCount(25_000, HOP.maxPieceUsd), 3);
  assert.ok(best && best.kind === "hop" && best.provider === "exolix" && best.pieces.length === 3);
  assert.equal(best.pieces.reduce((s, p) => s + p[0].amountIn, 0n), amountIn, "the pieces add up to the leg");
  for (const p of best.pieces) assert.ok(p[0].amountIn <= hopMax && p[0].provider === "oneclick" && p[1].amountIn === orderAmount(p[0].amountOut));
  assert.ok(options.some((o) => o.kind === "direct" && o.provider === "changenow"));
});

test("leg B pays out directly; the hop is leg A only", async () => {
  // Exolix serves only the hop chain, where it pays more than ChangeNOW pays on 4663.
  const rates = linear({ oneclick: 1, exolix: 0.3, changenow: 0.2 });
  const quote: QuoteFn = async (p, f, t, a) => (p === "exolix" && t === "eth@4663" ? null : rates(p, f, t, a));
  const { best, options } = await planLeg({ dir: "out", chainId: 4663, amountIn: 10n ** 13n, usdIn: 50, providers: ["changenow", "exolix"], hop: HOP }, quote);
  assert.ok(options.length > 0 && options.every((o) => o.kind === "direct"));
  assert.equal(best?.provider, "changenow", "on 4663 leg B the direct quote decides, even where the hop chain pays more");
});

test("the exchange order through the hop is for what arrived less the forward's gas", async () => {
  const seen: bigint[] = [];
  const quote: QuoteFn = rhOnly(async (p, f, t, a) => {
    if (p === "exolix") seen.push(a);
    return linear({ oneclick: 0.99, exolix: 4.3 })(p, f, t, a);
  });
  const fwd = 3n * 10n ** 12n;
  const { best } = await planLeg({ dir: "in", chainId: 4663, amountIn: 10n ** 17n, usdIn: 150, providers: ["exolix"], hop: HOP, hopForwardWei: fwd }, quote);
  const arrived = (10n ** 17n * 990_000n) / 1_000_000n;
  assert.deepEqual(seen, [arrived - fwd]);
  assert.ok(best?.kind === "hop" && best.pieces[0][1].amountIn === arrived - fwd);
  const tiny = await planLeg({ dir: "in", chainId: 4663, amountIn: 1000n, usdIn: 0.000001, providers: ["exolix"], hop: HOP, hopForwardWei: fwd }, quote);
  assert.equal(tiny.options.length, 0, "a piece that cannot pay its forward is no option");
});

test("an amount outside a provider's min or max is not an option", async () => {
  const quote = linear({ changenow: 4.1, exolix: 4.3 }, { exolix: { min: 10n ** 18n } });
  const small = await legOptions({ dir: "in", chainId: 42161, amountIn: 10n ** 17n, usdIn: 150, providers: ["changenow", "exolix"], hop: HOP }, quote);
  assert.deepEqual(small.map((o) => o.provider), ["changenow"]);
  const capped = linear({ changenow: 4.1, exolix: 4.3 }, { exolix: { max: 10n ** 17n } });
  const big = await planLeg({ dir: "in", chainId: 42161, amountIn: 10n ** 18n, usdIn: 1500, providers: ["changenow", "exolix"], hop: HOP }, capped);
  assert.equal(big.best?.provider, "changenow");
});

test("with no option, the bounds give the lowest minimum and the highest maximum of the direct quotes", async () => {
  const quote = linear({ changenow: 4.1, exolix: 4.3 }, { changenow: { min: 3n * 10n ** 17n, max: 5n * 10n ** 18n }, exolix: { min: 2n * 10n ** 17n, max: 2n * 10n ** 18n } });
  const low = await planLeg({ dir: "in", chainId: 42161, amountIn: 10n ** 17n, usdIn: 150, providers: ["changenow", "exolix"] }, quote);
  assert.equal(low.best, null);
  assert.deepEqual(low.bounds, { min: 2n * 10n ** 17n, max: 5n * 10n ** 18n });
  const silent: QuoteFn = async () => null;
  assert.equal((await planLeg({ dir: "in", chainId: 42161, amountIn: 10n ** 17n, usdIn: 150, providers: ["changenow"] }, silent)).bounds, null);
  assert.equal(forwardWei(10n ** 8n), 42_000n * 10n ** 8n);
});

test("a provider that fails to answer is skipped; no answer at all gives no option", async () => {
  const quote: QuoteFn = async (p, f, t, a) => {
    if (p === "exolix") throw new Error("timeout");
    return linear({ changenow: 4.1 })(p, f, t, a);
  };
  const r = await planLeg({ dir: "in", chainId: 42161, amountIn: 10n ** 18n, usdIn: 1500, providers: ["changenow", "exolix"], hop: HOP }, quote);
  assert.equal(r.best?.provider, "changenow");
  const none = await planLeg({ dir: "in", chainId: 42161, amountIn: 10n ** 18n, usdIn: 1500, providers: ["exolix"], hop: HOP }, quote);
  assert.equal(none.best, null);
});

test("on equal delivery a direct leg wins over the hop, then the earlier provider", () => {
  const step = { provider: "x", from: "a", to: "b", amountIn: 1n, amountOut: 5n };
  const opts = [
    { kind: "hop" as const, provider: "exolix", pieces: [[step, step]], delivered: 5n },
    { kind: "direct" as const, provider: "exolix", pieces: [[step]], delivered: 5n },
    { kind: "direct" as const, provider: "changenow", pieces: [[step]], delivered: 5n },
  ];
  assert.deepEqual(bestOption(opts, ["changenow", "exolix"]), opts[2]);
});

test("pieces split exactly and the route cost reads ETH in against ETH out", () => {
  assert.deepEqual(splitPieces(10n, 3), [3n, 3n, 4n]);
  assert.equal(pieceCount(null, 10_000), 1);
  assert.equal(pieceCount(10_000, 10_000), 1);
  assert.equal(pieceCount(10_001, 10_000), 2);
  assert.deepEqual(routeCost(10n ** 18n, (10n ** 18n * 9675n) / 10_000n), { wei: (10n ** 18n * 325n) / 10_000n, bps: 325 });
});

test("mainnet route 1: a wallet send carries its own fees, and a balance that holds the deposit plus real gas is enough", () => {
  // Measured 2026-12-15 on 4663: 0.020 gwei, 36,780 gas for the deposit transfer, 0.014126 ETH against a 0.014 deposit.
  const gp = 20_000_000n;
  const deposit = 14n * 10n ** 15n;
  const f = walletSendFees(gp, 36_780n, deposit, 14_126_192_899_312_988n);
  assert.equal(f.maxFeePerGas, 2n * gp);
  assert.equal(f.maxPriorityFeePerGas, 0n);
  assert.equal(f.gas, 44_136n, "the estimate plus a fifth");
  assert.equal(f.shortWei, 0n, "0.000126 ETH covers 44,136 gas at 0.04 gwei");
  // At MetaMask's own cap (about 3.93 gwei) the same balance falls short, which is the failure seen in the mainnet trial.
  assert.ok(walletSendFees(1_965_000_000n, 36_780n, deposit, 14_126_192_899_312_988n).shortWei > 0n);
  const exact = walletSendFees(gp, 36_780n, deposit, deposit);
  assert.equal(exact.shortWei, 44_136n * 2n * gp, "funding the deposit alone lacks exactly the gas");
});

test("Hop: the forward sends all but the gas set aside, and leg A counts as paid once every piece reached W1", () => {
  const gp = 10n ** 8n;
  const f = forwardPlan(10n ** 16n, gp)!;
  assert.equal(f.value + f.gas * f.maxFeePerGas, 10n ** 16n, "value plus the reserved gas is the whole balance");
  assert.equal(f.gas * f.maxFeePerGas, forwardWei(gp), "the reserve is what the planner deducted");
  assert.equal(forwardPlan(forwardWei(gp), gp), null, "a balance that only covers the gas forwards nothing");
  assert.equal(hopPaid([{ forwarded: true }, { forwarded: true }], 1), false, "one Monero payment for two pieces is not enough");
  assert.equal(hopPaid([{ forwarded: true }, { forwarded: false }], 2), false);
  assert.equal(hopPaid([{ forwarded: true }, { forwarded: true }], 2), true);
  assert.equal(hopPaid([], 3), false);
});

test("a hop order asks for whole 10^10 wei, so ChangeNOW and Exolix read it back exactly (15 significant digits)", () => {
  assert.equal(orderAmount(1_234_567_890_123_456_789n), 1_234_567_890_000_000_000n);
  assert.equal(orderAmount(ORDER_WEI_STEP - 1n), 0n, "under one step opens no order");
  assert.equal(orderAmount(0n), 0n);
  const big = 99_999_999_999_999_999_999n; // about 100 ETH, more than any $10,000 hop piece
  assert.ok(orderAmount(big).toString().replace(/0+$/, "").length <= 15);
});


test("mainnet route 2: the hop forward takes Arbitrum's gas estimate and stays inside what was set aside", () => {
  // Hop wallet 0xF6Bc… on 42161 received 0.009368697623968908; order cn-46908b93f76efd asks 0.00936785; a plain
  // transfer estimates 21,620 gas there; gas price 0.020106 gwei. A 21,000 limit was refused ("intrinsic gas too low").
  const received = 9_368_697_623_968_908n;
  const deposit = 9_367_850_000_000_000n;
  const f = hopForwardFee(received, deposit, 21_620n, 20_106_000n)!;
  assert.equal(f.gas, 25_944n);
  assert.ok(f.maxFeePerGas >= 20_106_000n);
  assert.ok(f.gas * f.maxFeePerGas <= received - deposit, "the forward never spends into the order's amount");
  // Never under 21,000, and no forward while the set-aside fee is under the gas price, or nothing is set aside.
  assert.equal(hopForwardFee(received, deposit, 15_000n, 1n)!.gas, 21_000n);
  assert.equal(hopForwardFee(received, deposit, 21_620n, 40_000_000n), null);
  assert.equal(hopForwardFee(deposit, deposit, 21_620n, 1n), null);
});
