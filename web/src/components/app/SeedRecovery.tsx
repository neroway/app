"use client";
/**
 * Earlier routes of this seed: find them on chain, read the Monero wallets of every route
 * number from 0 to the highest found plus 5 from a day the user gives, and send what they hold to the user's address.
 */
import { useEffect, useRef, useState } from "react";
import { formatEther, isAddress } from "viem";
import { getKeystore } from "@/engine/client";
import { findEarlierRoutes, readHopWallets, readRouteWallets, sweepHopWallets, sweepWallets, type HopHolding, type RecoveredWallet } from "@/lib/app/earlier";
import { chainLabel } from "@/lib/runtime";
import { recoveryRange } from "@/lib/app/recover";
import { useRouteApp } from "./RouteApp";

const xmr = (pico: string) => (Number(pico) / 1e12).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
const today = () => new Date().toISOString().slice(0, 10);
const KEEP_OPEN_MS = 5 * 60_000;

export function SeedRecovery() {
  const { cfg } = useRouteApp();
  const [found, setFound] = useState<number[] | null>(null);
  const [since, setSince] = useState(today());
  const [reading, setReading] = useState<{ index: number; last: number } | null>(null);
  const [read, setRead] = useState(false);
  const [wallets, setWallets] = useState<RecoveredWallet[]>([]);
  const [address, setAddress] = useState("");
  const [sent, setSent] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hops, setHops] = useState<HopHolding[]>([]);
  const [evmTo, setEvmTo] = useState("");
  const [hopSent, setHopSent] = useState<string[] | null>(null);
  const open = useRef<RecoveredWallet[]>([]);

  const closeAll = () => {
    for (const w of open.current) w.handle.terminate();
    open.current = [];
  };
  useEffect(() => closeAll, []);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    // A read from an early day runs longer than the 15 minute auto-lock, and the lock ends every open wallet: while the
    // task the user started runs, the seed stays open.
    const ks = await getKeystore();
    const keep = () => void ks.keepOpen().catch(() => {});
    keep();
    const timer = setInterval(keep, KEEP_OPEN_MS);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      clearInterval(timer);
      setBusy(null);
      setReading(null);
    }
  };

  const range = found ? recoveryRange(found) : [];

  const look = () =>
    run("look", async () => {
      setFound(await findEarlierRoutes(cfg!));
    });

  const readAll = () =>
    run("read", async () => {
      const t = Date.parse(`${since}T00:00:00Z`);
      if (!Number.isFinite(t)) throw new Error("Enter the day your first route started.");
      closeAll();
      setWallets([]);
      setSent(null);
      setRead(false);
      setHops([]);
      setHopSent(null);
      const last = range[range.length - 1];
      for (const index of range) {
        setReading({ index, last });
        await readRouteWallets(cfg!, index, t, (w) => {
          // Wallets that never received are closed at once; the rest stay open for the send.
          if (w.status.incoming.length === 0 && BigInt(w.status.balance) === 0n) return w.handle.terminate();
          open.current.push(w);
          setWallets((p) => [...p, w]);
        });
      }
      setHops(await readHopWallets(cfg!, range));
      setRead(true);
    });

  const send = () =>
    run("send", async () => {
      if (!address.trim()) throw new Error("Enter your Monero address.");
      setSent(await sweepWallets(cfg!, wallets, address));
      closeAll();
    });

  const sendHops = () =>
    run("hops", async () => {
      if (!isAddress(evmTo.trim())) throw new Error("Enter a full 0x address.");
      setHopSent(await sweepHopWallets(hops, evmTo.trim() as `0x${string}`));
    });

  const spendable = wallets.reduce((s, w) => s + BigInt(w.status.unlocked), 0n);
  const held = wallets.reduce((s, w) => s + BigInt(w.status.balance), 0n);

  return (
    <section className="glass p-6 md:p-8" aria-label="Earlier routes">
      <span className="kicker text-[11px]">Earlier routes</span>
      <h3 className="mt-2 text-[20px] text-ink">Bring back the Monero of earlier routes</h3>
      <p className="mt-2 max-w-[62ch] text-[14.5px] text-muted">
        Your seed makes the same route keys on any device. Find this seed&apos;s earlier routes, read their Monero wallets from
        the day your first route started, and send what they hold to your own Monero address.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button className="btn btn-ghost btn-sm" onClick={look} disabled={!!busy}>
          {busy === "look" ? "Looking" : "Look for earlier routes"}
        </button>
        {found && (
          <span className="mono text-[13px] text-muted" aria-live="polite" data-found={found.join(",")}>
            {found.length ? `Used route numbers: ${found.join(", ")}` : "No earlier routes of this seed on the networks this site reads"}
          </span>
        )}
      </div>

      {found && (
        <div className="mt-5 grid gap-3 md:grid-cols-[180px_auto] md:items-end">
          <label className="grid gap-1 text-[12.5px] text-faint">
            First route started on
            <input className="field mono h-[40px]" type="date" max={today()} value={since} onChange={(e) => setSince(e.target.value)} aria-label="First route start day" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-light" onClick={readAll} disabled={!!busy}>
              {busy === "read" ? "Reading the Monero chain" : `Read routes 0 to ${range[range.length - 1]}`}
            </button>
            {reading && (
              <span className="mono text-[12.5px] text-faint" aria-live="polite">
                Route {reading.index} of {reading.last}
              </span>
            )}
          </div>
        </div>
      )}

      {read && wallets.length === 0 && (
        <p className="mono mt-5 text-[13px] text-muted" aria-live="polite">
          These route wallets hold no Monero from {since} on.
        </p>
      )}
      {wallets.length > 0 && (
        <ul className="rows mono mt-5 text-[12.5px]" aria-label="Route wallets">
          {wallets.map((w) => (
            <li key={`${w.index}:${w.label}`} className="grid gap-1 py-2.5 md:grid-cols-[110px_1fr_180px]" data-wallet={`${w.index}:${w.label}`}>
              <span className="text-muted">
                Route {w.index} · {w.label}
              </span>
              <span className="break-all text-faint">{w.status.address}</span>
              <span className="text-ink md:text-right">
                {xmr(w.status.balance)} XMR
                {w.status.unlocked !== w.status.balance && <span className="block text-faint">{xmr(w.status.unlocked)} ready to send</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {held > 0n && !sent && (
        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
          <label className="grid gap-1 text-[12.5px] text-faint">
            Your Monero address
            <input className="field mono h-[40px]" spellCheck={false} autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Your Monero address" />
          </label>
          <div>
            <button className="btn btn-ember" onClick={send} disabled={!!busy || spendable === 0n}>
              {busy === "send" ? "Sending" : spendable === 0n ? "Waiting for confirmations" : `Send ${xmr(spendable.toString())} XMR`}
            </button>
          </div>
        </div>
      )}

      {hops.length > 0 && (
        <div className="mt-6 grid gap-3" aria-label="Hop wallets">
          <ul className="rows mono text-[12.5px]">
            {hops.map((h) => (
              <li key={`${h.index}:${h.piece}`} className="grid gap-1 py-2.5 md:grid-cols-[110px_1fr_180px]" data-hop={`${h.index}:${h.piece}`}>
                <span className="text-muted">
                  Route {h.index} · hop {h.piece + 1}
                </span>
                <span className="break-all text-faint">
                  {h.wallet} · {cfg ? chainLabel(cfg, h.chainId) : h.chainId}
                </span>
                <span className="text-ink md:text-right">{Number(formatEther(h.wei)).toLocaleString("en-US", { maximumFractionDigits: 8 })} ETH</span>
              </li>
            ))}
          </ul>
          {!hopSent && (
            <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <label className="grid gap-1 text-[12.5px] text-faint">
                Your 0x address
                <input className="field mono h-[40px]" spellCheck={false} autoComplete="off" value={evmTo} onChange={(e) => setEvmTo(e.target.value)} aria-label="Your 0x address" />
              </label>
              <div>
                <button className="btn btn-ember" onClick={sendHops} disabled={!!busy}>
                  {busy === "hops" ? "Sending" : "Send the ETH"}
                </button>
              </div>
            </div>
          )}
          {hopSent && (
            <p className="mono break-all text-[13px] text-mint" aria-live="polite">
              Sent in {hopSent.length} {hopSent.length === 1 ? "transaction" : "transactions"}: {hopSent.join(", ")}
            </p>
          )}
        </div>
      )}

      {sent && (
        <p className="mono mt-5 break-all text-[13px] text-mint" aria-live="polite">
          Sent in {sent.length} {sent.length === 1 ? "transaction" : "transactions"}: {sent.join(", ")}
        </p>
      )}
      {error && (
        <p className="mt-4 text-[14px] text-rose" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
