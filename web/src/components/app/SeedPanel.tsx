"use client";
/** Seed: create (words shown once for the backup), restore from 24 words, unlock with the password, lock. */
import { useState } from "react";
import { getKeystore } from "@/engine/client";
import { findEarlierRoutes } from "@/lib/app/earlier";
import { MIN_PASSWORD, passwordStrength } from "@/lib/password";
import { useRouteApp } from "./RouteApp";

export function SeedPanel() {
  const { on, cfg, keystore, refreshKeystore, runner } = useRouteApp();
  const [mode, setMode] = useState<"create" | "restore">("create");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [words, setWords] = useState("");
  const [backup, setBackup] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!on) return null;
  if (!keystore) return <div className="glass h-[140px] animate-pulse" aria-busy="true" />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (backup) {
    return (
      <section className="glass p-6 md:p-8" aria-label="Seed backup">
        <span className="kicker text-[11px]">Your seed</span>
        <h2 className="mt-3 text-[28px] font-medium tracking-[-0.03em]">Write these 24 words down.</h2>
        <p className="mt-2 max-w-[60ch] text-[15px] text-muted">
          They make every route key of this browser. Restore them on any device and every route key comes back. This is the only time they show here.
        </p>
        <ol className="mono mt-6 grid grid-cols-2 gap-2 text-[14px] sm:grid-cols-3 lg:grid-cols-4" aria-label="Seed words">
          {backup.map((w, i) => (
            <li key={i} className="rounded-[6px] border border-line px-3 py-2">
              <span className="mr-2 text-faint">{String(i + 1).padStart(2, "0")}</span>
              <span data-word={i + 1}>{w}</span>
            </li>
          ))}
        </ol>
        <label className="mt-6 flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-[var(--color-ember)]" />
          I wrote these 24 words down
        </label>
        <button className="btn btn-light mt-5" disabled={!saved} onClick={() => setBackup(null)}>
          Continue
        </button>
      </section>
    );
  }

  if (keystore.unlocked) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line px-4 py-3 text-[14px]" aria-label="Seed status">
        <span>
          <span className="mr-2 inline-block h-2 w-2 rounded-full bg-mint align-middle" />
          Seed unlocked in this browser
          {runner?.keptOpen && <span className="mt-1 block text-[12.5px] text-muted">Stays unlocked while your route moves, so keep this tab open until it is paid.</span>}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={() => run(async () => void (await (await getKeystore()).lock(), await refreshKeystore()))}>
          Lock
        </button>
      </div>
    );
  }

  if (keystore.hasSeed) {
    return (
      <form
        className="glass p-6 md:p-8"
        aria-label="Unlock seed"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await (await getKeystore()).unlock({ password });
            setPassword("");
            await refreshKeystore();
          });
        }}
      >
        <span className="kicker text-[11px]">This browser holds a seed</span>
        <h2 className="mt-3 text-[28px] font-medium tracking-[-0.03em]">Unlock to continue your routes.</h2>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input className="field sm:max-w-[320px]" type="password" autoComplete="current-password" placeholder="Password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn btn-light" disabled={busy || !password}>
            {busy ? "Unlocking" : "Unlock"}
          </button>
        </div>
        {error && <p className="mt-3 text-[14px] text-rose" role="alert">{error}</p>}
      </form>
    );
  }

  return (
    <section className="glass p-6 md:p-8" aria-label="Seed setup">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="kicker text-[11px]">Keys in your browser</span>
          <h2 className="mt-3 text-[28px] font-medium tracking-[-0.03em]">{mode === "create" ? "Make your seed." : "Restore your seed."}</h2>
        </div>
        <div className="seg" role="group" aria-label="Seed setup">
          <button type="button" aria-pressed={mode === "create"} onClick={() => setMode("create")}>
            New seed
          </button>
          <button type="button" aria-pressed={mode === "restore"} onClick={() => setMode("restore")}>
            I have a seed
          </button>
        </div>
      </div>
      <p className="mt-3 max-w-[62ch] text-[15px] text-muted">
        One 24-word seed makes a key for every route. It stays in this browser, encrypted with a password you choose here.
      </p>
      <form
        className="mt-6 grid gap-3 md:max-w-[560px]"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            if (password !== repeat) throw new Error("The two passwords differ.");
            const ks = await getKeystore();
            if (mode === "create") {
              const { mnemonic } = await ks.create({ password });
              setBackup(mnemonic.split(" "));
              setSaved(false);
            } else {
              await ks.restore({ mnemonic: words, password });
              setWords("");
              // a restored seed's used indices are found on chain and never offered again.
              if (cfg) void findEarlierRoutes(cfg).catch(() => {});
            }
            setPassword("");
            setRepeat("");
            await refreshKeystore();
          });
        }}
      >
        {mode === "restore" && (
          <textarea className="field mono min-h-[110px] py-3" spellCheck={false} autoComplete="off" placeholder="24 words" aria-label="Seed words" value={words} onChange={(e) => setWords(e.target.value)} />
        )}
        <input className="field" type="password" autoComplete="new-password" placeholder={`Password, at least ${MIN_PASSWORD} characters`} aria-label="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {password && <StrengthHint password={password} />}
        <input className="field" type="password" autoComplete="new-password" placeholder="Repeat the password" aria-label="Repeat password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        <div>
          <button className="btn btn-light" disabled={busy || password.length < MIN_PASSWORD}>
            {busy ? "Working" : mode === "create" ? "Make my seed" : "Restore"}
          </button>
        </div>
        {error && <p className="text-[14px] text-rose" role="alert">{error}</p>}
      </form>
    </section>
  );
}

function StrengthHint({ password }: { password: string }) {
  const s = passwordStrength(password);
  const tone = ["text-rose", "text-amber", "text-muted", "text-mint"][s.level];
  return (
    <div className="flex items-center gap-3 text-[13px]" aria-live="polite" aria-label="Password strength">
      <span className="flex gap-1" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={`h-1.5 w-8 rounded-full ${n <= s.level ? (s.level === 3 ? "bg-mint" : s.level === 2 ? "bg-ink/60" : "bg-amber") : "bg-line"}`} />
        ))}
      </span>
      <span className={`mono ${tone}`}>{s.label}</span>
      <span className="text-faint">{s.hint}</span>
    </div>
  );
}
