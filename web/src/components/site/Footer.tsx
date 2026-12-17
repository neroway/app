"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { utcClock } from "@/lib/format";
import { SITE, xUrl } from "@/lib/site";
import { Mark } from "./Mark";

const COLS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/route/", label: "Route builder" },
      { href: "/routes/", label: "Route progress" },
      { href: "/score/", label: "Linkability score" },
      { href: "/schedules/", label: "Schedules and stocks" },
    ],
  },
  {
    title: "On this site",
    links: [
      { href: "/#what", label: "What Neroway does" },
      { href: "/#how", label: "How a route moves" },
      { href: "/#keys", label: "Keys in your browser" },
      { href: "/burn/", label: "Weekly burn" },
      { href: "/#proof", label: "Contracts and parameters" },
      { href: "/#faq", label: "Questions" },
    ],
  },
  {
    title: "Privacy",
    links: [
      { href: "/privacy/", label: "What stays in your browser" },
      { href: "/privacy/#requests", label: "What leaves it" },
    ],
  },
];

export function Footer() {
  const [now, setNow] = useState<string>("");
  useEffect(() => {
    const t = () => setNow(utcClock(new Date()));
    t();
    const id = setInterval(t, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <footer className="relative z-0 border-t border-line bg-[#060608] lg:sticky lg:bottom-0">
      <div className="mx-auto grid max-w-[1440px] gap-12 px-5 py-16 md:grid-cols-3 md:px-8 lg:grid-cols-[1.3fr_repeat(3,1fr)]">
        {/* Tablets: the brand on its own row, the three link columns under it, so no link wraps. */}
        <div className="md:col-span-3 lg:col-span-1">
          <Link href="/" className="flex items-center gap-2.5 text-[28px] font-medium tracking-[-0.03em]">
            <Mark size={26} />
            Neroway
          </Link>
          <p className="mt-4 max-w-[30ch] text-[15px] text-muted">{SITE.description}</p>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
            <a href={SITE.GITHUB_URL} target="_blank" rel="noreferrer" className="text-ink underline-offset-4 hover:underline">
              Neroway on GitHub
            </a>
            {xUrl && (
              <a href={xUrl} target="_blank" rel="noreferrer" className="text-ink underline-offset-4 hover:underline">
                Neroway on X
              </a>
            )}
          </div>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <p className="kicker">{c.title}</p>
            <ul className="mt-3 space-y-0.5">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-block py-2 text-[15px] text-muted transition-colors hover:text-ink">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-5 md:px-8">
        <span className="mono text-[12px] text-faint">Robinhood Chain · Arbitrum · Base · Monero</span>
        <span className="mono text-[12px] text-faint" suppressHydrationWarning>
          {now}
        </span>
      </div>
    </footer>
  );
}
