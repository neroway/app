"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { NAV_LEFT, NAV_RIGHT } from "@/lib/site";
import { WalletButton } from "@/components/wallet/WalletButton";
import { Mark } from "./Mark";
import { GitHubButton } from "./GitHubButton";
import { XButton } from "./XButton";

/** Split header: links left, wordmark centred, links right, then X and the one loud control. Same on every page. */
export function Header() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const onLanding = path === "/";

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => {
      root.style.overflow = before;
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  const link = (href: string, label: string) => {
    const active = href !== "/" && path.startsWith(href.replace(/#.*/, "")) && !href.includes("#");
    return (
      <Link
        key={href + label}
        href={href}
        className={`relative -mx-2 px-2 py-3 text-[15px] transition-colors ${active ? "text-ink" : "text-muted hover:text-ink"}`}
      >
        {label}
        {active && <span className="absolute bottom-[1px] left-2 right-2 h-[2px] rounded bg-ember" />}
      </Link>
    );
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-300 ${
        open ? "border-b border-line bg-obsidian" : scrolled ? "border-b border-line bg-obsidian/80 backdrop-blur-xl" : "border-b border-transparent"
      }`}
    >
      <div className="mx-auto grid h-[68px] max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-6 px-5 md:px-8">
        <nav aria-label="Main" className="hidden items-center gap-8 lg:flex">
          {NAV_LEFT.map((l) => link(l.href, l.label))}
        </nav>
        <Link href="/" className="col-start-1 flex items-center gap-2.5 justify-self-start text-[22px] font-medium tracking-[-0.03em] text-ink lg:col-start-2 lg:justify-self-center lg:text-[26px]">
          <Mark size={24} />
          Neroway
        </Link>
        <div className="col-start-3 flex items-center justify-end gap-4 lg:gap-8">
          <nav aria-label="More" className="hidden items-center gap-8 lg:flex">
            {NAV_RIGHT.map((l) => link(l.href, l.label))}
          </nav>
          <GitHubButton />
          <XButton />
          <div className="hidden sm:block">
            {onLanding ? (
              <Link href="/route/" className="btn btn-light btn-sm">
                Start a route
              </Link>
            ) : (
              <WalletButton compact />
            )}
          </div>
          <button
            className="grid h-[38px] w-[38px] place-items-center rounded-[6px] border border-line lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" stroke="currentColor" strokeWidth="1.6">
              {open ? <path d="M3 3l10 10M13 3L3 13" /> : <path d="M2 5h12M2 11h12" />}
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <div className="h-[calc(100svh-68px)] overflow-y-auto overscroll-contain border-t border-line bg-obsidian px-5 pb-8 pt-2 lg:hidden">
          <nav aria-label="Menu" className="flex flex-col">
            {[...NAV_LEFT, ...NAV_RIGHT].map((l) => (
              <Link key={l.href + l.label} href={l.href} onClick={() => setOpen(false)} className="border-b border-line py-3.5 text-[17px] text-ink">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="mt-5 flex gap-3">
            <Link href="/route/" onClick={() => setOpen(false)} className="btn btn-light flex-1">
              Start a route
            </Link>
            <WalletButton />
          </div>
        </div>
      )}
    </header>
  );
}
