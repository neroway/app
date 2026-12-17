/**
 * Each asset's own mark, served from this site (`public/logos`, 128 px PNG): ETH the Ethereum diamond; USDG Global
 * Dollar; USDe Ethena; USDC Circle; NVDA, AAPL and TSLA each company's mark; SPY State Street's mark; PONS and CASHCAT
 * the token's own (Cashcat from cashcat.cc). An asset without a mark is not listed
 * (logos.test.ts).
 */
export const LOGOS: Record<string, string> = {
  ETH: "/logos/eth.png",
  USDG: "/logos/usdg.png",
  USDe: "/logos/usde.png",
  USDC: "/logos/usdc.png",
  NVDA: "/logos/nvda.png",
  AAPL: "/logos/aapl.png",
  SPY: "/logos/spy.png",
  TSLA: "/logos/tsla.png",
  PONS: "/logos/pons.png",
  CASHCAT: "/logos/cashcat.png",
};

export function logoOf(symbol: string): string | null {
  return LOGOS[symbol] ?? null;
}
