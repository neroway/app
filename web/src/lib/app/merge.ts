/**
 * Route record writes as patches. A writer takes a snapshot (`base`), works on a copy (`next`) and
 * commits only what it changed, onto the record as it stands now (`cur`). So the runner updating an exchange status
 * cannot erase a deposit hash the page wrote meanwhile, and nobody moves a route back along the state order.
 */
import type { RouteState } from "../data/types";
import type { AppRoute } from "./types";

/** Position along the route states. Held and refunded states sit beside their open state; DONE and a leg A refund are ends. */
export const STATE_RANK: Record<RouteState, number> = {
  DRAFT: 0,
  SIGNED: 1,
  LEG_A_OPEN: 2,
  LEG_A_HELD: 2,
  LEG_A_HOP: 2,
  LEG_A_PAID: 3,
  W1_READY: 4,
  SPLIT_SENT: 5,
  W2_READY: 6,
  LEG_B_OPEN: 7,
  LEG_B_HELD: 7,
  LEG_B_REFUNDED: 7,
  PAID: 8,
  SCHEDULED: 9,
  DONE: 10,
  LEG_A_REFUNDED: 10,
};

type Path = (string | number)[];
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

/** Leaf changes from `a` to `b`. Objects and equal-length arrays recurse; anything else is one leaf. */
function diff(a: unknown, b: unknown, path: Path, out: { path: Path; value: unknown }[]) {
  if (same(a, b)) return;
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], [...path, k], out);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    a.forEach((v, i) => diff(v, b[i], [...path, i], out));
    return;
  }
  out.push({ path, value: b });
}

function setAt(root: Record<string, unknown>, path: Path, value: unknown) {
  let o: Record<string | number, unknown> = root;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    if (o[k] === null || typeof o[k] !== "object") o[k] = typeof path[i + 1] === "number" ? [] : {};
    o = o[k] as Record<string | number, unknown>;
  }
  const last = path[path.length - 1];
  if (value === undefined) delete o[last];
  else o[last] = structuredClone(value);
}

/**
 * Applies the writer's changes (`base` to `next`) onto `cur`. Returns the record to store, or null when the write must
 * be dropped: `cur` has moved further along the state order than the writer's snapshot, so the writer worked on a
 * past it no longer owns, or the result would stand before `cur`.
 */
export function mergeRoute(base: AppRoute, next: AppRoute, cur: AppRoute): AppRoute | null {
  if (STATE_RANK[cur.state] > STATE_RANK[base.state]) return null;
  if (STATE_RANK[next.state] < STATE_RANK[cur.state]) return null;
  const out = structuredClone(cur) as AppRoute & Record<string, unknown>;
  const changes: { path: Path; value: unknown }[] = [];
  const { log: baseLog, ...baseRest } = base;
  const { log: nextLog, ...nextRest } = next;
  diff(baseRest, nextRest, [], changes);
  for (const c of changes) setAt(out, c.path, c.value);
  // Step logs are appended by every writer: keep both, in time order.
  const added = nextLog.slice(baseLog.length);
  out.log = [...cur.log, ...added].sort((x, y) => x.t - y.t);
  // A deposit, once recorded, stays recorded; so does each hop piece's deposit and forward.
  if (cur.legA?.depositTx && out.legA && !out.legA.depositTx) out.legA.depositTx = cur.legA.depositTx;
  cur.hop?.forEach((p, j) => {
    const o = out.hop?.[j];
    if (!o) return;
    if (p.depositTx && !o.depositTx) o.depositTx = p.depositTx;
    if (p.forwardRaw && !o.forwardRaw) Object.assign(o, { forwardRaw: p.forwardRaw, forwardTx: p.forwardTx });
  });
  out.rev = (cur.rev ?? 0) + 1;
  return out;
}

/** For a write that is one mutation of the record as it stands (the page's handlers): the same guards. */
export function guardedMutation(cur: AppRoute, mutate: (r: AppRoute) => void): AppRoute {
  const next = structuredClone(cur);
  mutate(next);
  if (STATE_RANK[next.state] < STATE_RANK[cur.state]) throw new Error("This route has already moved on.");
  if (cur.legA?.depositTx && next.legA && !next.legA.depositTx) throw new Error("This route's deposit is already recorded.");
  if (cur.hop?.some((p, j) => p.depositTx && !next.hop?.[j]?.depositTx)) throw new Error("This route's deposit is already recorded.");
  next.rev = (cur.rev ?? 0) + 1;
  return next;
}

/**
 * Makes `target` equal to `source` in place, keeping the identity of every object and equal-length array both share,
 * so a step that holds a reference into the record (one W2 plan, one pending order) keeps working after a commit.
 */
export function syncInto(target: Record<string, unknown>, source: Record<string, unknown>) {
  for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
  for (const k of Object.keys(source)) {
    const t = target[k];
    const s = source[k];
    if (isObj(t) && isObj(s)) syncInto(t, s);
    else if (Array.isArray(t) && Array.isArray(s) && t.length === s.length) {
      s.forEach((v, i) => {
        if (isObj(t[i]) && isObj(v)) syncInto(t[i] as Record<string, unknown>, v);
        else t[i] = structuredClone(v);
      });
    } else target[k] = structuredClone(s);
  }
}
