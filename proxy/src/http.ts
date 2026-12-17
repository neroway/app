import { ProxyError } from "./types.ts";

/** The fetch the adapters use; tests pass their own. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface Upstream {
  fetch: Fetch;
  timeoutMs: number;
}

/**
 * One call to a provider. A provider 4xx becomes `provider_refused` (its own text goes to the browser as `detail`,
 * never to a log); 404 returns null when `notFoundIsNull`; a timeout, a network error or a 5xx becomes
 * `provider_unavailable`. Nothing here writes to stdout.
 */
export async function call<T>(up: Upstream, url: string, init: RequestInit & { notFoundIsNull?: boolean } = {}): Promise<T | null> {
  let r: Response;
  try {
    // "manual", not "error": the Workers runtime accepts only "follow" or "manual" (host B, 2026-12-14)
    r = await up.fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(up.timeoutMs) });
  } catch {
    throw new ProxyError(502, "provider_unavailable", "The exchange did not answer. Try again in a minute.");
  }
  const text = await r.text().catch(() => "");
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (r.status === 404 && init.notFoundIsNull) return null;
  if (r.status >= 500 || r.status === 429 || (r.status >= 300 && r.status < 400)) throw new ProxyError(502, "provider_unavailable", "The exchange did not answer. Try again in a minute.");
  if (r.status >= 400) throw new ProxyError(400, "provider_refused", "The exchange refused this request.", providerText(body));
  if (body === null || typeof body !== "object") throw new ProxyError(502, "provider_format", "The exchange answered in an unexpected format.");
  return body as T;
}

/** The provider's own error text, short, for the browser only. */
export function providerText(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const parts = [b.message, b.error, b.errors && typeof b.errors === "object" ? Object.values(b.errors as object).join("; ") : null]
    .filter((x): x is string => typeof x === "string" && x.length > 0);
  return parts.length ? parts.join(": ").slice(0, 200) : null;
}

export const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
