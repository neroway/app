"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAccount, useConnect, useConnectors, useDisconnect } from "wagmi";
import { short } from "@/lib/format";

const noop = () => () => {};

/** The wallets the browser announces (EIP-6963); a picker only when there is more than one. */
export function WalletButton({ compact = false }: { compact?: boolean }) {
  const { address, isConnected } = useAccount();
  const connectors = useConnectors();
  const { connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  const wallets = announced.length > 0 ? announced : connectors.filter((c) => c.id === "injected");
  const cls = compact ? "btn btn-light btn-sm" : "btn btn-light";

  if (!mounted) return <button className={cls}>Connect wallet</button>;

  if (isConnected && address) {
    return (
      <div className="relative" ref={ref}>
        <button className="btn btn-ghost btn-sm mono" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {short(address)}
        </button>
        {open && (
          <div className="menu" role="menu">
            <button
              role="menuitem"
              className="menu-item"
              onClick={() => {
                void navigator.clipboard?.writeText(address);
                setOpen(false);
              }}
            >
              Copy address
            </button>
            <button
              role="menuitem"
              className="menu-item"
              onClick={() => {
                disconnect();
                setOpen(false);
              }}
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }

  if (wallets.length === 0) {
    return (
      <a className={cls} href="https://ethereum.org/wallets/find-wallet/" target="_blank" rel="noreferrer">
        Get a wallet
      </a>
    );
  }

  if (wallets.length === 1) {
    return (
      <button className={cls} disabled={isPending} onClick={() => connect({ connector: wallets[0] })}>
        {isPending ? "Connecting" : "Connect wallet"}
      </button>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button className={cls} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Connect wallet
      </button>
      {open && (
        <div className="menu" role="menu">
          {wallets.map((c) => (
            <button
              key={c.uid}
              role="menuitem"
              className="menu-item"
              onClick={() => {
                connect({ connector: c });
                setOpen(false);
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.icon ? <img src={c.icon} alt="" width={18} height={18} /> : null}
              {c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
