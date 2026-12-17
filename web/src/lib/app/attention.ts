/**
 * What the user should know about this browser's routes without looking at the page (two routes
 * waited hours for an unlock or a check nobody saw). The tab title carries it, "(about 40 to 70 min) Route progress",
 * "(Deposit due) …", "(Unlock to continue) …", and a browser notification says when a route is paid or needs an unlock
 * while the tab is in the background. Notifications are asked for once, when the user signs a route.
 */
import type { AppRoute } from "./types";
import { moneyInFlight } from "./inflight.ts";
import { minutesLeft, spanLabel, type Span } from "./eta.ts";

const PAID = ["PAID", "DONE"];
/** Kept for the tab only: a route had money in flight when this tab last read the routes (they read empty when locked). */
export const INFLIGHT_KEY = "neroway:inflight";

export interface Notice {
  title: string;
  body: string;
}

export interface Attention {
  /** Shown in front of the page title in brackets; null leaves the title alone. */
  prefix: string | null;
  notices: Notice[];
  /** Each route's state as last seen, to tell a new payout from an old one. */
  seen: Map<string, string>;
  inflight: boolean;
}

type R = Pick<AppRoute, "id" | "state" | "halted" | "legA" | "hop" | "required" | "w1" | "w2" | "draft">;

/**
 * @param seen  the previous call's `seen`; null on the first read after the page loads (nothing is announced then).
 * @param wasInflight  a route had money in flight before (sessionStorage), for a locked seed whose routes read empty.
 */
export function attention(routes: R[], unlocked: boolean, seen: Map<string, string> | null, wasInflight: boolean, now: number): Attention {
  const notices: Notice[] = [];
  const next = new Map(routes.map((r) => [r.id, r.state]));
  if (!unlocked) {
    if (wasInflight && seen && seen.size > 0) notices.push({ title: "Unlock to continue your route", body: "Your route waits for your seed in the Neroway tab." });
    return { prefix: wasInflight ? "Unlock to continue" : null, notices, seen: wasInflight ? new Map() : next, inflight: wasInflight };
  }
  if (seen)
    for (const r of routes)
      if (PAID.includes(r.state) && !PAID.includes(seen.get(r.id) ?? "PAID"))
        notices.push({ title: "Your route is paid", body: "Its payouts reached your destinations." });
  const live = routes.filter((r) => !r.halted);
  const inflight = live.some(moneyInFlight);
  let prefix: string | null = null;
  if (live.some((r) => r.state === "LEG_A_OPEN" && !moneyInFlight(r))) prefix = "Deposit due";
  else {
    const left = live.map((r) => minutesLeft(r, now)).filter((s): s is Span => s !== null);
    if (left.length) prefix = spanLabel([Math.max(...left.map((s) => s[0])), Math.max(...left.map((s) => s[1]))]);
  }
  return { prefix, notices, seen: next, inflight };
}

/** "(about 1 to 2 h) Route progress · Neroway" from either title. */
export function titled(title: string, prefix: string | null): string {
  const base = title.replace(/^\([^)]*\) /, "");
  return prefix ? `(${prefix}) ${base}` : base;
}

/** Asks once for notifications, from a click (signing a route). */
export function askToNotify() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().catch(() => {});
}

/** Shows a notice when the tab is in the background and notifications are allowed. */
export function notify(n: Notice) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || document.visibilityState === "visible") return;
  try {
    new Notification(n.title, { body: n.body, tag: n.title });
  } catch {
    // some mobile browsers allow notifications only from a service worker; the tab title still says it
  }
}
