import type {
  Asset,
  BurnSource,
  ContractEntry,
  ExchangeHealthSource,
  RoutePlanner,
  RouteStore,
} from "./types.ts";

export * from "./types.ts";

/** Assets an exchange lists for these chains (06-traction, verified 2026-12-12). Each has its mark in `logos.ts`. */
export const ASSETS: Asset[] = [
  { symbol: "ETH", name: "Ethereum", chainId: 4663, kind: "native", directPayout: true, source: true },
  { symbol: "USDG", name: "Global Dollar", chainId: 4663, kind: "stable", directPayout: true, source: true },
  { symbol: "USDe", name: "Ethena USDe", chainId: 4663, kind: "stable", directPayout: true, source: false },
  { symbol: "NVDA", name: "NVIDIA", chainId: 4663, kind: "stock", directPayout: true, source: true },
  { symbol: "AAPL", name: "Apple", chainId: 4663, kind: "stock", directPayout: true, source: true },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", chainId: 4663, kind: "stock", directPayout: true, source: true },
  { symbol: "PONS", name: "Pons", chainId: 4663, kind: "token", directPayout: true, source: false },
  { symbol: "CASHCAT", name: "Cashcat", chainId: 4663, kind: "token", directPayout: true, source: false },
  { symbol: "ETH", name: "Ethereum", chainId: 42161, kind: "native", directPayout: true, source: true },
  { symbol: "USDC", name: "USD Coin", chainId: 42161, kind: "stable", directPayout: true, source: true },
  { symbol: "ETH", name: "Ethereum", chainId: 8453, kind: "native", directPayout: true, source: true },
  { symbol: "USDC", name: "USD Coin", chainId: 8453, kind: "stable", directPayout: true, source: true },
];

/** Deployed 2026-12-15 (deployments/<id>.json); every one an exact match on Sourcify. */
const ESCROW = "0x5f400b0e0A3D8Aa6d5f4C89A917b7701729d33ab";
const RECEIVER = "0x015Dc9d245AC5D3F19D36E5056c52Dc1369d17eB";
export const CONTRACTS: ContractEntry[] = [
  { name: "RouteEscrow", role: "Holds scheduled routes and runs signed orders", chains: [4663, 42161, 8453], address: { 4663: ESCROW, 42161: ESCROW, 8453: ESCROW } },
  { name: "Receiver", role: "One clone per route, pushes funds to the escrow", chains: [4663, 42161, 8453], address: { 4663: RECEIVER, 42161: RECEIVER, 8453: RECEIVER } },
  { name: "StockVenue", role: "Stock buys with an oracle-bounded minimum", chains: [4663], address: { 4663: "0x8A35c7E66d4bD011D71CCF4Da2C6e055b27dEF0a" } },
  { name: "FeedRegistry", role: "Price feed per stock token", chains: [4663], address: { 4663: "0x362D8985B08E59B28Ac93b66BBa6F4A3F1424373" } },
  { name: "BuybackVault", role: "Hourly buyback, every token bought is burned", chains: [4663], address: { 4663: "0x5E9eC87b5Ce47B8D07ea95Fcc45c4A878367E9D7" } },
];

/** Each chain's explorer (the same ones the runtime file names) and the Sourcify page of a verified contract. */
export const EXPLORER: Record<number, string> = {
  4663: "https://robinhoodchain.blockscout.com",
  42161: "https://arbiscan.io",
  8453: "https://basescan.org",
};
export const sourcifyUrl = (chainId: number, address: string) => `https://repo.sourcify.dev/${chainId}/${address}`;

/** Protocol values only. */
export const PARAMETERS: { name: string; value: string; source: string }[] = [
  { name: "Fee", value: "Up to 0.5% inside the first exchange rate, up to 0.4% inside the second", source: "fees" },
  { name: "Fee split", value: "90% buyback and burn · 10% operations", source: "fees" },
  { name: "Monero wallets per route", value: "W1, then 1 to 4 W2", source: "route" },
  { name: "Schedules", value: "Once, every day or every week", source: "route" },
  { name: "Buyback cadence", value: "Each hour, 1/168 of the week's budget", source: "BuybackVault" },
  { name: "Burn address", value: "0x000000000000000000000000000000000000dEaD", source: "RouteEscrow" },
  { name: "Order signing", value: 'EIP-712 · "Neroway" version 1', source: "RouteEscrow" },
  { name: "Keys", value: "One 24-word seed, one key per route (HKDF-SHA256)", source: "keys" },
];

/** Keystore and Monero worker arrive with the wallet; until then this browser holds no routes. */
export const routeStore: RouteStore = {
  wired: false,
  async list() {
    return [];
  },
};

/** Provider proxy and order signing arrive with the proxy and the wallet. */
export const routePlanner: RoutePlanner = {
  wired: false,
  async quote() {
    return null;
  },
  async sign() {
    return null;
  },
};

/** BuybackVault reads, where the host's runtime config names a vault; otherwise none yet. */
export const burnSource: BurnSource = {
  wired: true,
  async list() {
    const { burnReports } = await import("../app/burn");
    return burnReports().catch(() => []);
  },
  async treasury() {
    return [];
  },
};

/** Weekly exchange record arrives with the health monitor. */
export const exchangeHealth: ExchangeHealthSource = {
  wired: false,
  async week() {
    return null;
  },
};
