"use client";
import { useSyncExternalStore } from "react";

let now = 0;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  subs.add(cb);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      subs.forEach((f) => f());
    }, 5_000);
  }
  return () => {
    subs.delete(cb);
    if (!subs.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Wall clock in ms, refreshed every 5 s; 0 before the first client render. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now, () => 0);
}
