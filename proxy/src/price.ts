/**
 * Dollar prices for the per-route cap ($100,000, enforced by the browser and by the proxy). Kraken first, then
 * Bitfinex, both public tickers that list ETH and XMR (both answered on 2026-12-13). Held in
 * memory for a minute; when both fail, a price up to ten minutes old is still used, and after that `create` is
 * refused (fail closed) while quotes and status reads go on.
 */
import type { Fetch } from "./http.ts";

export interface Prices {
  ethUsd: number;
  xmrUsd: number;
}

export interface PriceBases {
  kraken: string;
  bitfinex: string;
}

const REFRESH_MS = 60_000;
const MAX_AGE_MS = 10 * 60_000;

export class PriceSource {
  private cached: { p: Prices; at: number } | null = null;
  private inflight: Promise<Prices | null> | null = null;
  private readonly fetch: Fetch;
  private readonly bases: PriceBases;
  private readonly timeoutMs: number;

  constructor(fetch: Fetch, bases: PriceBases, timeoutMs: number) {
    this.fetch = fetch;
    this.bases = bases;
    this.timeoutMs = timeoutMs;
  }

  async get(now = Date.now()): Promise<Prices | null> {
    if (this.cached && now - this.cached.at < REFRESH_MS) return this.cached.p;
    this.inflight ??= this.load().finally(() => (this.inflight = null));
    const p = await this.inflight;
    if (p) {
      this.cached = { p, at: now };
      return p;
    }
    return this.cached && now - this.cached.at < MAX_AGE_MS ? this.cached.p : null;
  }

  private async json(url: string): Promise<unknown> {
    const r = await this.fetch(url, { signal: AbortSignal.timeout(this.timeoutMs), redirect: "manual" });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }

  private async load(): Promise<Prices | null> {
    for (const read of [() => this.kraken(), () => this.bitfinex()]) {
      try {
        const p = await read();
        if (p.ethUsd > 0 && p.xmrUsd > 0 && Number.isFinite(p.ethUsd) && Number.isFinite(p.xmrUsd)) return p;
      } catch {
        // next source
      }
    }
    return null;
  }

  private async kraken(): Promise<Prices> {
    const j = (await this.json(`${this.bases.kraken}/0/public/Ticker?pair=XETHZUSD,XXMRZUSD`)) as { result: Record<string, { a: string[]; b: string[] }> };
    const mid = (k: string) => (Number(j.result[k].a[0]) + Number(j.result[k].b[0])) / 2;
    return { ethUsd: mid("XETHZUSD"), xmrUsd: mid("XXMRZUSD") };
  }

  private async bitfinex(): Promise<Prices> {
    const j = (await this.json(`${this.bases.bitfinex}/v2/tickers?symbols=tETHUSD,tXMRUSD`)) as [string, number, number, number, number][];
    const mid = (s: string) => {
      const t = j.find((x) => x[0] === s)!;
      return (t[1] + t[3]) / 2;
    };
    return { ethUsd: mid("tETHUSD"), xmrUsd: mid("tXMRUSD") };
  }
}

/** Dollar value of an amount in smallest units. */
export function usdOf(kind: "eth" | "xmr", amount: bigint, p: Prices): number {
  return kind === "eth" ? (Number(amount) / 1e18) * p.ethUsd : (Number(amount) / 1e12) * p.xmrUsd;
}
