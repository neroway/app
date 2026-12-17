"use client";
import { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { useMedia } from "@/components/motion/scroll";

const STOPS = [
  { id: "what", n: "01", name: "What it does" },
  { id: "how", n: "02", name: "How it moves" },
  { id: "score", n: "03", name: "Score" },
  { id: "app", n: "04", name: "Builder" },
  { id: "keys", n: "05", name: "Keys" },
  { id: "quantum", n: "06", name: "Post-quantum" },
  { id: "stocks", n: "07", name: "Stocks" },
  { id: "exchanges", n: "08", name: "Exchanges" },
  { id: "burn", n: "09", name: "Burn" },
  { id: "proof", n: "10", name: "Proof" },
  { id: "faq", n: "11", name: "Questions" },
  { id: "start", n: "12", name: "First route" },
];

/**
 * The page as a route: a thin glass tube in the right margin, an ember bead at the reader's position and one stop per
 * FIG, placed where that section really starts. Names show on hover, so the rail never covers the content.
 */
export function RouteRail() {
  // mounted only where it shows (xl and up), so phones run none of its scroll work
  return useMedia("(min-width: 1280px)") ? <Rail /> : null;
}

function Rail() {
  const reduce = useReducedMotion();
  const { scrollYProgress, scrollY } = useScroll();
  const bead = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.3 });
  const top = useTransform(bead, [0, 1], ["0%", "100%"]);
  const show = useTransform(scrollY, (y): number => (typeof window !== "undefined" && y > window.innerHeight * 0.55 ? 1 : 0));
  const opacity = useSpring(show, { stiffness: 120, damping: 24 });
  const [active, setActive] = useState("");
  const [at, setAt] = useState<Record<string, number>>({});

  useEffect(() => {
    const els = STOPS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const measure = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const next: Record<string, number> = {};
      for (const el of els) next[el.id] = Math.min(1, Math.max(0, (el.getBoundingClientRect().top + window.scrollY) / max));
      setAt(next);
    };
    const first = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => {
      cancelAnimationFrame(first);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <motion.nav
      aria-label="Sections"
      className="fixed right-3 top-1/2 z-40 hidden -translate-y-1/2 xl:block"
      style={{ opacity: reduce ? 1 : opacity }}
    >
      <div className="rounded-full border border-white/10 bg-[#0c0c0f]/88 px-[5px] py-3">
        <div className="relative mx-auto h-[min(46vh,360px)] w-[2px] rounded bg-white/10">
          <motion.div className="absolute inset-x-0 top-0 h-full origin-top rounded bg-gradient-to-b from-ember to-ember-soft" style={{ scaleY: bead }} />
          {STOPS.map((s) =>
            at[s.id] === undefined ? null : (
              <a
                key={s.id}
                href={`#${s.id}`}
                aria-label={`${s.n} ${s.name}`}
                className="group absolute left-1/2 grid h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 place-items-center"
                style={{ top: `${at[s.id] * 100}%` }}
              >
                <span className={`block h-[5px] w-[5px] rounded-full transition-colors ${active === s.id ? "bg-[#ffd39a]" : "bg-white/35 group-hover:bg-white/70"}`} />
                <span className="mono pointer-events-none absolute right-[18px] whitespace-nowrap rounded-[5px] border border-white/10 bg-[#0c0c0f]/95 px-2 py-0.5 text-[11px] text-ink opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                  <span className="text-ember-soft">{s.n}</span> {s.name}
                </span>
              </a>
            ),
          )}
          <motion.span
            className="pointer-events-none absolute left-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ffd39a] shadow-[0_0_14px_4px_rgba(255,95,31,0.75)]"
            style={{ top }}
          />
        </div>
      </div>
    </motion.nav>
  );
}
