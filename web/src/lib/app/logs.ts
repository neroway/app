/**
 * Event reads in bounded pieces. Public RPCs cap eth_getLogs ranges (Robinhood Chain 50,000 blocks, others 10,000),
 * and a chain at 100 to 200 ms per block passes that in hours, so every log read here walks a range in spans, halves
 * the span when the RPC refuses it, and stops after a call budget. The caller keeps the returned cursor and goes on
 * from there on its next pass.
 */
const DEFAULT_SPAN = 10_000n;
const MIN_SPAN = 500n;

const tooWide = (e: unknown) => /range|limit|too many|exceed|10000|50000|-32005|-32602/i.test(String((e as Error)?.message ?? e) + String((e as { code?: number })?.code ?? ""));

/**
 * Read `fetch(from, to)` over [from, to] in spans, at most `maxCalls` calls. Returns what it found and `next`, the
 * first block it has not read yet (to + 1 when it covered the whole range).
 */
export async function scanRange<T>(
  fetch: (from: bigint, to: bigint) => Promise<T[]>,
  from: bigint,
  to: bigint,
  { span = DEFAULT_SPAN, maxCalls = 20 }: { span?: bigint; maxCalls?: number } = {},
): Promise<{ items: T[]; next: bigint }> {
  const items: T[] = [];
  let cursor = from;
  let s = span;
  let calls = 0;
  while (cursor <= to && calls < maxCalls) {
    const end = cursor + s - 1n < to ? cursor + s - 1n : to;
    calls++;
    try {
      items.push(...(await fetch(cursor, end)));
      cursor = end + 1n;
    } catch (e) {
      if (!tooWide(e) || s <= MIN_SPAN) throw e;
      s = s / 2n;
    }
  }
  return { items, next: cursor };
}
