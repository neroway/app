/**
 * Earlier routes of a restored seed. Route indices are used in order, so a restore
 * reads indices from 0 upward and stops after GAP_LIMIT unused ones in a row. The predicate decides what "used" means
 * (a local record, chain evidence of the route's Receiver, a Monero output in W1); it is passed in so this file stays
 * free of browser APIs and runs under node --test.
 */
export const GAP_LIMIT = 5;

/** Monero's target block time, for turning a date into a restore height. */
const BLOCK_MS = 120_000;
/** One day of blocks before the given date, so a transaction on that date is never missed. */
const MARGIN_BLOCKS = 720;

/** Indices from 0 upward that `used` finds in use, stopping after `limit` unused in a row (or at `max`). */
export async function gapScan(used: (index: number) => Promise<boolean>, limit = GAP_LIMIT, max = 1000): Promise<number[]> {
  const found: number[] = [];
  let gap = 0;
  for (let i = 0; i < max && gap < limit; i++) {
    if (await used(i)) {
      found.push(i);
      gap = 0;
    } else gap++;
  }
  return found;
}

/** The recovery screen reads indices 0 up to the highest used one plus GAP_LIMIT (0 to 4 when none was found). */
export function recoveryRange(found: number[]): number[] {
  const last = (found.length ? Math.max(...found) : -1) + GAP_LIMIT;
  return Array.from({ length: last + 1 }, (_, i) => i);
}

/** A restore height for wallets that may have received from `date` on, given the tip now. */
export function heightFor(date: number, tip: number, now = Date.now()): number {
  const back = Math.ceil(Math.max(0, now - date) / BLOCK_MS) + MARGIN_BLOCKS;
  return Math.max(1, tip - back);
}
