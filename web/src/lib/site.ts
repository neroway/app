/** Site constants. The X button hides while X_HANDLE is empty; GITHUB_URL is the project's public GitHub account. */
export const SITE = {
  name: "Neroway",
  description: "Send ETH, dollars or stock tokens privately from Robinhood Chain, Arbitrum and Base. They pass through two Monero wallets only your browser holds and land at fresh addresses, now or on a schedule.",
  X_HANDLE: "",
  GITHUB_URL: "https://github.com/neroway",
} as const;

export const xUrl = SITE.X_HANDLE ? `https://x.com/${SITE.X_HANDLE}` : "";

export const NAV_LEFT = [
  { href: "/route/", label: "Route" },
  { href: "/score/", label: "Score" },
  { href: "/schedules/", label: "Schedules" },
] as const;

export const NAV_RIGHT = [
  { href: "/schedules/#stocks", label: "Stocks" },
  { href: "/burn/", label: "Burn" },
  { href: "/privacy/", label: "Privacy" },
] as const;
