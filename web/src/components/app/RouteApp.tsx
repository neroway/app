"use client";
/**
 * Route app context. Reads the host's runtime config; when it turns the route app on, starts the keystore worker, the
 * route runner and the route list. On a host that keeps it off, nothing here loads and the site shows "Coming soon".
 */
import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { getKeystore } from "@/engine/client";
import type { KeystoreStatus } from "@/engine/protocol";
import { runtimeConfig, type RuntimeConfig } from "@/lib/runtime";
import { Runner } from "@/lib/app/runner";
import { routesDb } from "@/lib/app/store";
import type { AppRoute } from "@/lib/app/types";
import { attention, INFLIGHT_KEY, notify, titled } from "@/lib/app/attention";

interface RouteAppState {
  cfg: RuntimeConfig | null;
  on: boolean;
  keystore: KeystoreStatus | null;
  routes: AppRoute[] | null;
  runner: Runner | null;
  refreshKeystore: () => Promise<void>;
  /** Re-renders on every runner change (wallet sync progress). */
  tick: number;
}

const Ctx = createContext<RouteAppState>({
  cfg: null,
  on: false,
  keystore: null,
  routes: null,
  runner: null,
  refreshKeystore: async () => {},
  tick: 0,
});

export function RouteAppProvider({ children }: { children: ReactNode }) {
  const [cfg, setCfg] = useState<RuntimeConfig | null>(null);
  const [keystore, setKeystore] = useState<KeystoreStatus | null>(null);
  const [routes, setRoutes] = useState<AppRoute[] | null>(null);
  const [tick, bump] = useReducer((x: number) => x + 1, 0);
  const runner = useRef<Runner | null>(null);
  const [runnerState, setRunner] = useState<Runner | null>(null);

  const refreshKeystore = useCallback(async () => {
    const ks = await getKeystore();
    setKeystore(await ks.status());
    routesDb.refresh(); // sealed records (M6) read again after an unlock or a lock
    void runner.current?.tickAll();
  }, []);

  useEffect(() => {
    let off = () => {};
    let alive = true;
    void runtimeConfig().then(async (c) => {
      if (!alive) return;
      setCfg(c);
      if (!c.routeApp) return;
      await refreshKeystore();
      const load = () => routesDb.list().then((r) => alive && setRoutes(r));
      await load();
      const unsub = routesDb.subscribe(load);
      const r = new Runner(c);
      runner.current = r;
      setRunner(r);
      const unrun = r.onChange(bump);
      const unlock = r.onLock(() => void refreshKeystore());
      r.start();
      off = () => {
        unsub();
        unrun();
        unlock();
        r.stop();
      };
    });
    return () => {
      alive = false;
      off();
    };
  }, [refreshKeystore]);

  // The tab title and a background notification say what the routes need (attention.ts).
  const seen = useRef<Map<string, string> | null>(null);
  const unlocked = !!keystore?.unlocked;
  useEffect(() => {
    if (!routes || !keystore) return;
    const was = sessionStorage.getItem(INFLIGHT_KEY) === "1";
    const a = attention(keystore.hasSeed ? routes : [], unlocked, seen.current, was && keystore.hasSeed, Date.now());
    seen.current = a.seen;
    if (unlocked) {
      if (a.inflight) sessionStorage.setItem(INFLIGHT_KEY, "1");
      else sessionStorage.removeItem(INFLIGHT_KEY);
    }
    const t = titled(document.title, a.prefix);
    if (t !== document.title) document.title = t;
    a.notices.forEach(notify);
  }, [routes, keystore, unlocked, tick]);

  return (
    <Ctx.Provider value={{ cfg, on: !!cfg?.routeApp, keystore, routes, runner: runnerState, refreshKeystore, tick }}>{children}</Ctx.Provider>
  );
}

export const useRouteApp = () => useContext(Ctx);
