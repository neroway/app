/**
 * before a route index is signed, its W1 is read over the last two days of Monero
 * blocks, so the same seed in use on another device does not hand out the same W1 twice. The check for the next index
 * starts while the builder is open; signing waits for it and never signs on an index whose check has not passed.
 * Free of browser APIs so it runs under node --test; the browser wiring is in w1check.browser.ts.
 */

/** Two days of Monero blocks at the 2 minute target. */
export const W1_WINDOW_BLOCKS = 1440;
/** A passed check is reused for this long; after that the window has moved and the read runs again. */
export const W1_CHECK_TTL_MS = 10 * 60_000;

/** A W1 that ever received or sent belongs to a route already. */
export function w1Used(s: { incoming: unknown[]; outgoing: unknown[] }): boolean {
  return s.incoming.length > 0 || s.outgoing.length > 0;
}

/**
 * One check per index at a time: a second ask for the same index joins the read in flight. A failed read is not kept,
 * so the next ask reads again; a result is kept for `ttl`.
 */
export function makeChecker(read: (index: number) => Promise<boolean>, ttl = W1_CHECK_TTL_MS, now = () => Date.now()) {
  const memo = new Map<number, { at: number; p: Promise<boolean> }>();
  return (index: number): Promise<boolean> => {
    const hit = memo.get(index);
    if (hit && now() - hit.at < ttl) return hit.p;
    const p = read(index);
    memo.set(index, { at: now(), p });
    p.catch(() => {
      if (memo.get(index)?.p === p) memo.delete(index);
    });
    return p;
  };
}
