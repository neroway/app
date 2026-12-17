/**
 * Route records in this browser's IndexedDB. Each record is stored sealed by the keystore worker under a key from the
 * seed (engine/records.ts): a row holds the record id, its revision and the ciphertext, nothing else. While
 * the seed is locked the list reads empty and writes are refused.
 *
 * Writes are patches (merge.ts). Sealing is asynchronous, which IndexedDB transactions cannot wait on, so a
 * write reads and opens the row, merges, seals, and then puts the new row in one transaction only if the stored
 * revision is still the one it read; otherwise it reads again.
 */
import { getKeystore } from "@/engine/client";
import { guardedMutation, mergeRoute } from "./merge";
import type { AppRoute } from "./types";

const DB = "neroway-routes";
let dbp: Promise<IDBDatabase> | null = null;
const listeners = new Set<() => void>();

/** A stored row. Older builds stored the record itself; such a row is read once and sealed on the next unlock. */
type Row = { id: string; rev: number; iv: Uint8Array; ct: Uint8Array } | (AppRoute & { ct?: undefined });

export class RoutesLocked extends Error {
  constructor() {
    super("Unlock your seed to read and change your routes.");
    this.name = "RoutesLocked";
  }
}

function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("routes", { keyPath: "id" });
      r.result.createObjectStore("meta");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error ?? new Error("aborted"));
      }),
  );
}

const revOf = (row: Row | undefined) => (row ? (row.rev ?? 0) : -1);

async function keystore() {
  const ks = await getKeystore();
  if (!(await ks.status()).unlocked) throw new RoutesLocked();
  return ks;
}

async function open(rows: Row[]): Promise<AppRoute[]> {
  const sealed = rows.filter((r): r is Extract<Row, { iv: Uint8Array }> => !!r.ct);
  const plain = rows.filter((r) => !r.ct) as AppRoute[];
  if (!sealed.length) return plain;
  const ks = await keystore();
  const { items } = await ks.openRecords({ items: sealed.map(({ id, iv, ct }) => ({ id, iv, ct })) });
  return [...plain, ...items.map((x) => JSON.parse(x.json) as AppRoute)];
}

async function seal(r: AppRoute): Promise<Row> {
  const ks = await keystore();
  const { items } = await ks.sealRecords({ items: [{ id: r.id, json: JSON.stringify(r) }] });
  return { id: r.id, rev: r.rev ?? 0, iv: items[0].iv, ct: items[0].ct };
}

/** Puts `row` only if the stored row still has revision `expected` (-1: no row yet). True when written. */
async function putIf(row: Row, expected: number): Promise<boolean> {
  const d = await db();
  return new Promise<boolean>((resolve, reject) => {
    const t = d.transaction("routes", "readwrite");
    const s = t.objectStore("routes");
    let ok = false;
    const g = s.get(row.id);
    g.onsuccess = () => {
      if (revOf(g.result as Row | undefined) !== expected) return;
      s.put(row);
      ok = true;
    };
    t.oncomplete = () => resolve(ok);
    t.onerror = () => reject(t.error);
  });
}

const rawGet = (id: string) => tx<Row | undefined>("routes", "readonly", (s) => s.get(id));

/** Read, change, seal, put-if-unchanged; again on a lost race. `change` returns the record to store, or null for none. */
async function write(id: string, change: (cur: AppRoute | undefined) => AppRoute | null): Promise<AppRoute | null> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await rawGet(id);
    const cur = row ? (await open([row]))[0] : undefined;
    const out = change(cur);
    if (!out) return null;
    if (await putIf(await seal(out), revOf(row))) {
      listeners.forEach((cb) => cb());
      return out;
    }
  }
  throw new Error("This route is busy in another tab. Try again.");
}

export const routesDb = {
  /** Every route, newest first; empty while the seed is locked. Rows from older builds are sealed on the way. */
  async list(): Promise<AppRoute[]> {
    const rows = await tx<Row[]>("routes", "readonly", (s) => s.getAll());
    let all: AppRoute[];
    try {
      all = await open(rows);
    } catch (e) {
      if (e instanceof RoutesLocked || (e as Error).message === "locked") return [];
      throw e;
    }
    for (const r of rows.filter((x) => !x.ct) as AppRoute[]) await putIf(await seal(r), revOf(r)).catch(() => false);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async get(id: string): Promise<AppRoute | undefined> {
    const row = await rawGet(id);
    return row ? (await open([row]))[0] : undefined;
  },
  /** True when a record with this id exists, sealed or not (no unlock needed). */
  async has(id: string): Promise<boolean> {
    return !!(await rawGet(id));
  },
  /** A new record only; an existing id is refused, so a second sign can never overwrite a route. */
  async add(r: AppRoute): Promise<void> {
    const row = await seal({ ...r, rev: 1 });
    if (!(await putIf(row, -1))) throw new Error("A route with this index is already stored in this browser.");
    listeners.forEach((cb) => cb());
  },
  /**
   * Commits a writer's changes (`base` to `next`) onto the stored record (merge.ts). Returns the stored result, or
   * null when the write was dropped because the record moved on.
   */
  commit(base: AppRoute, next: AppRoute): Promise<AppRoute | null> {
    return write(base.id, (cur) => (cur ? mergeRoute(base, next, cur) : null));
  },
  /** One mutation of the record as stored; refused if it would move the route back. */
  async update(id: string, mutate: (r: AppRoute) => void): Promise<AppRoute> {
    const out = await write(id, (cur) => {
      if (!cur) throw new Error("This route is not in this browser.");
      return guardedMutation(cur, mutate);
    });
    return out!;
  },
  /** The next route index, read and advanced in one transaction (two tabs never get the same one). */
  async nextIndex(): Promise<number> {
    const d = await db();
    return new Promise<number>((resolve, reject) => {
      const t = d.transaction("meta", "readwrite");
      const s = t.objectStore("meta");
      let n = 0;
      const g = s.get("nextIndex");
      g.onsuccess = () => {
        n = (g.result as number | undefined) ?? 0;
        s.put(n + 1, "nextIndex");
      };
      t.oncomplete = () => resolve(n);
      t.onerror = () => reject(t.error);
    });
  },
  /** The index the next route would take, without taking it. */
  async peekIndex(): Promise<number> {
    return ((await tx<number | undefined>("meta", "readonly", (s) => s.get("nextIndex"))) ?? 0) as number;
  },
  /** Moves the counter past `index` (an index found in use is never offered again). */
  async skipPast(index: number): Promise<void> {
    const d = await db();
    await new Promise<void>((resolve, reject) => {
      const t = d.transaction("meta", "readwrite");
      const s = t.objectStore("meta");
      const g = s.get("nextIndex");
      g.onsuccess = () => {
        if (((g.result as number | undefined) ?? 0) <= index) s.put(index + 1, "nextIndex");
      };
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },
  async clear(): Promise<void> {
    await tx("routes", "readwrite", (s) => s.clear());
    await tx("meta", "readwrite", (s) => s.clear());
    listeners.forEach((cb) => cb());
  },
  /** Tells every reader to read again (after an unlock, when sealed rows become readable). */
  refresh() {
    listeners.forEach((cb) => cb());
  },
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
};
