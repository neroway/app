"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useTransform } from "framer-motion";
import { useTrackedProgress } from "@/components/motion/scroll";
import { ROUTE_STEPS } from "@/lib/route";

const NODES = [
  { x: 40, label: "Source" },
  { x: 175, label: "Exchange" },
  { x: 310, label: "W1" },
  { x: 445, label: "W2a..d" },
  { x: 580, label: "Exchange" },
  { x: 715, label: "Payouts" },
];
// which node lights at each step
const LIT = [0, 1, 2, 3, 3, 4, 5];

function usePinned() {
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px) and (min-height: 680px) and (prefers-reduced-motion: no-preference)");
    const on = () => setPinned(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return pinned;
}

function Diagram({ step }: { step: number }) {
  const lit = LIT[step];
  return (
    <svg viewBox="0 0 760 150" className="w-full" role="img" aria-label={`Route diagram, step ${step + 1}: ${ROUTE_STEPS[step].label}`}>
      <line x1="40" y1="60" x2="715" y2="60" stroke="rgb(20 18 20 / 0.14)" strokeWidth="2" />
      <motion.line
        x1="40"
        y1="60"
        y2="60"
        stroke="#ff5f1f"
        strokeWidth="3"
        initial={false}
        animate={{ x2: NODES[lit].x }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
      />
      {step >= 3 &&
        [-26, 0, 26].map((dy, i) => (
          <motion.path
            key={dy}
            d={`M 310 60 C 360 60 380 ${60 + dy} 445 ${60 + dy}`}
            fill="none"
            stroke="#ff5f1f"
            strokeWidth="2"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, delay: i * 0.12 }}
          />
        ))}
      {NODES.map((n, i) => (
        <g key={n.label + i}>
          <circle
            cx={n.x}
            cy="60"
            r={i === 2 ? 17 : 9}
            fill={i <= lit ? (i === 2 ? "#ff5f1f" : "#141214") : "#f1e9e4"}
            stroke={i <= lit ? "#ff5f1f" : "rgb(20 18 20 / 0.3)"}
            strokeWidth="2"
            style={{ transition: "fill .5s, stroke .5s" }}
          />
          <text x={n.x} y="112" textAnchor="middle" fontFamily="JetBrains Mono Variable, monospace" fontSize="13" fill={i <= lit ? "#141214" : "#8a827b"}>
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function HowItMoves() {
  const pinned = usePinned();

  const head = (
    <div>
      <p className="fig">FIG 02 · HOW A ROUTE MOVES</p>
      <h2 id="how-title" className="h2 mt-5">
        Seven states.
        <br />
        One route you hold.
      </h2>
      <p className="mt-5 max-w-[46ch] text-[17px] text-cream-muted">
        A route is one transfer, from your wallet to every address it pays. It moves through seven states, and each
        one has an exit you control. Close the tab at any point; the route picks up where it stood when you come back.
      </p>
    </div>
  );

  if (!pinned) {
    return (
      <section id="how" className="light relative" aria-labelledby="how-title">
        <div className="mx-auto max-w-[1440px] px-5 py-24 md:px-8">
          {head}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/plates/band-mechanism-768.webp" alt="" className="mt-10 w-full rounded-[12px]" loading="lazy" />
          <ol className="rows mt-10">
            {ROUTE_STEPS.map((s, i) => (
              <li key={s.label} className="grid grid-cols-[56px_1fr] gap-4 py-6">
                <span className="mono text-[13px] text-cream-muted">{String(i + 1).padStart(2, "0")} / 07</span>
                <div>
                  <h3 className="text-[22px] font-medium tracking-[-0.02em]">{s.label}</h3>
                  <p className="mt-2 text-[16px] text-cream-muted">{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    );
  }

  return <PinnedHow head={head} />;
}

/** Mounted only when pinned, so the scroll target exists when useScroll starts tracking it. */
function PinnedHow({ head }: { head: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const scrollYProgress = useTrackedProgress(wrap, "pin");
  useMotionValueEvent(scrollYProgress, "change", (v) => {
    setStep(Math.min(ROUTE_STEPS.length - 1, Math.max(0, Math.floor(v * ROUTE_STEPS.length))));
  });
  // the mechanism slides past as the route advances, at a slower pace than the card in front of it
  const plateX = useTransform(scrollYProgress, [0, 1], ["4%", "-12%"]);
  const plateScale = useTransform(scrollYProgress, [0, 1], [1.04, 1.12]);
  const cardY = useTransform(scrollYProgress, [0, 1], [40, -40]);
  const rail = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <section id="how" className="light relative" aria-labelledby="how-title">
      <div ref={wrap} style={{ height: `${ROUTE_STEPS.length * 62 + 40}vh` }}>
        <div className="sticky top-0 flex h-screen items-center overflow-hidden">
          { }
          <motion.img
            src="/plates/band-mechanism.webp"
            alt=""
            className="pointer-events-none absolute right-0 top-[8%] w-[66%] max-w-[1100px] opacity-95 will-change-transform"
            style={{ x: plateX, scale: plateScale }}
            loading="lazy"
          />
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[3px] bg-black/5" aria-hidden="true">
            <motion.div className="h-full origin-left bg-ember" style={{ scaleX: rail }} />
          </div>
          <div className="relative mx-auto grid w-full max-w-[1440px] grid-cols-[0.9fr_1.1fr] gap-16 px-8">
            <div className="flex flex-col justify-center">
              {head}
              <div className="mt-10 flex items-center gap-4">
                <span className="mono text-[13px]">
                  <span className="text-[28px] font-medium tracking-[-0.03em]">{String(step + 1).padStart(2, "0")}</span>
                  <span className="text-cream-muted"> / 07</span>
                </span>
                <div className="flex gap-1.5">
                  {ROUTE_STEPS.map((s, i) => (
                    <span key={s.label} className={`h-[3px] w-8 rounded transition-colors duration-500 ${i <= step ? "bg-ember" : "bg-black/10"}`} />
                  ))}
                </div>
              </div>
            </div>
            <motion.div className="flex flex-col justify-end pb-6 pt-[38vh]" style={{ y: cardY }}>
              <div className="glass-clear p-7">
                <Diagram step={step} />
                <AnimatePresence mode="wait">
                  <motion.div
                    key={step}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-4 border-t border-cream-line pt-5"
                  >
                    <h3 className="text-[26px] font-medium tracking-[-0.025em]">{ROUTE_STEPS[step].label}</h3>
                    <p className="mt-2 max-w-[52ch] text-[16px] text-cream-muted">{ROUTE_STEPS[step].detail}</p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
