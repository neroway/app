/**
 * Settings from an environment record (Node's `process.env` on host A, the Worker's `env` on host B). Every value has
 * a working default except the partner keys: without `CHANGENOW_API_KEY` the ChangeNOW adapter is off, without
 * `EXOLIX_API_KEY` Exolix runs key-free with no affiliate fee (so not on leg A), without `ONECLICK_API_KEY` 1Click runs
 * key-free with its 25 bps surcharge. `.env.example` lists them all.
 */
import { ChangeNow } from "./adapters/changenow.ts";
import { Exolix } from "./adapters/exolix.ts";
import { OneClick } from "./adapters/oneclick.ts";
import type { Fetch, Upstream } from "./http.ts";
import { PriceSource } from "./price.ts";
import type { Adapter } from "./types.ts";

export type Env = Record<string, string | undefined>;

export interface Config {
  role: "a" | "b";
  origins: string[];
  adapters: Adapter[];
  /** Markup the browser states on leg A orders (0.5%); every other order states 0. */
  legAMarkupBps: number;
  maxUsd: number;
  /** Header that carries the client address (behind Caddy or Cloudflare); empty: the socket address. */
  clientIpHeader: string;
}

const int = (v: string | undefined, d: number) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : d);

export function loadConfig(env: Env, fetch: Fetch): { cfg: Config; prices: PriceSource } {
  const role = env.PROXY_ROLE === "b" ? "b" : "a";
  const up: Upstream = { fetch, timeoutMs: int(env.UPSTREAM_TIMEOUT_MS, 15_000) };
  const enabled = (env.PROXY_PROVIDERS ?? "changenow,exolix,oneclick").split(",").map((s) => s.trim()).filter(Boolean);
  const adapters: Adapter[] = [];
  for (const id of enabled) {
    if (id === "changenow" && env.CHANGENOW_API_KEY) adapters.push(new ChangeNow(up, env.CHANGENOW_API_KEY.trim(), int(env.CHANGENOW_MARKUP_BPS, 40), env.CHANGENOW_BASE, env.CHANGENOW_API_KEY_NOFEE?.trim() || null));
    if (id === "exolix") adapters.push(new Exolix(up, env.EXOLIX_API_KEY?.trim() || null, int(env.EXOLIX_MARKUP_BPS, 30), env.EXOLIX_BASE));
    if (id === "oneclick") adapters.push(new OneClick(up, env.ONECLICK_API_KEY?.trim() || null, BigInt(env.ONECLICK_MIN_WEI?.trim() || "100000000000000"), env.ONECLICK_BASE));
  }
  const prices = new PriceSource(fetch, { kraken: env.PRICE_KRAKEN_BASE ?? "https://api.kraken.com", bitfinex: env.PRICE_BITFINEX_BASE ?? "https://api-pub.bitfinex.com" }, up.timeoutMs);
  return {
    cfg: {
      role,
      origins: (env.PROXY_ORIGINS ?? "http://localhost:3255,http://127.0.0.1:3255").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean),
      adapters,
      legAMarkupBps: int(env.PROXY_LEG_A_MARKUP_BPS, 50),
      maxUsd: int(env.PROXY_MAX_USD, 100_000),
      clientIpHeader: (env.PROXY_CLIENT_IP_HEADER ?? "").trim().toLowerCase(),
    },
    prices,
  };
}
