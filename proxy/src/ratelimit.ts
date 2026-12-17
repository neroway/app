/**
 * In-memory rate limit (no state on disk). One token bucket per client address and request class; the
 * address is a map key only, never written anywhere, and the map forgets idle clients.
 */
export interface Limit {
  /** Requests allowed in a burst. */
  burst: number;
  /** Tokens added per second. */
  perSec: number;
}

const MAX_KEYS = 50_000;

export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private readonly limits: Record<string, Limit>;

  constructor(limits: Record<string, Limit>) {
    this.limits = limits;
  }

  /** True when the request may go on. */
  take(cls: string, client: string, now = Date.now()): boolean {
    const l = this.limits[cls];
    if (!l) return true;
    const key = `${cls}|${client}`;
    const b = this.buckets.get(key) ?? { tokens: l.burst, at: now };
    b.tokens = Math.min(l.burst, b.tokens + ((now - b.at) / 1000) * l.perSec);
    b.at = now;
    if (b.tokens < 1) {
      this.buckets.set(key, b);
      return false;
    }
    b.tokens -= 1;
    this.buckets.set(key, b);
    if (this.buckets.size > MAX_KEYS) this.prune(now);
    return true;
  }

  private prune(now: number) {
    for (const [k, b] of this.buckets) if (now - b.at > 10 * 60_000) this.buckets.delete(k);
    // still full of active clients: drop the oldest half rather than grow without bound
    if (this.buckets.size > MAX_KEYS) {
      let n = this.buckets.size / 2;
      for (const k of this.buckets.keys()) {
        if (n-- <= 0) break;
        this.buckets.delete(k);
      }
    }
  }
}

export const DEFAULT_LIMITS: Record<string, Limit> = {
  quote: { burst: 60, perSec: 1 },
  create: { burst: 6, perSec: 0.1 },
  status: { burst: 60, perSec: 1 },
};
