"use client";
import type { ReactNode } from "react";
import { motion, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { useEnterProgress, usePassProgress, useSmooth } from "@/components/motion/Parallax";

const EXPO = [0.16, 1, 0.3, 1] as const;

/** The app frame rises out of the page and settles flat as it reaches the middle of the screen. */
export function AppFrame({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const { ref, progress } = useEnterProgress("35%");
  const p = useSmooth(progress);
  const rotateX = useTransform(p, [0, 1], [18, 0]);
  const scale = useTransform(p, [0, 1], [0.88, 1]);
  const y = useTransform(p, [0, 1], [90, 0]);
  const glow = useTransform(p, [0, 1], [0.15, 1]);
  return (
    <div ref={ref} className="relative mt-14" style={{ perspective: 1600 }}>
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-[6%] -bottom-[14%] top-[30%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(255,95,31,0.24),rgba(255,95,31,0.08)_55%,transparent)] will-change-[opacity]"
        style={reduce ? undefined : { opacity: glow }}
      />
      <motion.div style={reduce ? undefined : { rotateX, scale, y, transformOrigin: "50% 0%" }} className="relative will-change-transform">
        {children}
      </motion.div>
    </div>
  );
}

/* A month of one signed route: recurring payouts and a weekly stock buy. Pattern only, no amounts. */
const DAYS = 30;
const PAYOUT_DAYS = [1, 8, 15, 22, 29];
const BUY_DAYS = [3, 10, 17, 24];
const BUY_ASSET = ["NVDA", "AAPL", "SPY", "NVDA"];

/** The month plays as the rail scrolls through: the line draws, each payout and buy lands on its day. */
export function ScheduleRail() {
  const reduce = useReducedMotion();
  const { ref, progress } = useEnterProgress("30%");
  const p = useSmooth(progress);
  const line = useTransform(p, [0.05, 0.95], [0, 1]);
  return (
    <div ref={ref} className="relative mt-10 h-[150px]">
      <div className="absolute inset-x-0 top-[70px] h-[2px] bg-white/8" />
      <motion.div
        className="absolute inset-x-0 top-[70px] h-[2px] origin-left bg-gradient-to-r from-ember via-ember-soft to-white/40"
        style={reduce ? undefined : { scaleX: line }}
      />
      {Array.from({ length: DAYS + 1 }, (_, d) => (
        <span key={d} className="absolute top-[64px] h-[14px] w-px bg-white/15" style={{ left: `${(d / DAYS) * 100}%` }} />
      ))}
      {PAYOUT_DAYS.map((d) => (
        <Marker key={`p${d}`} p={line} at={d / DAYS} reduce={!!reduce} top={30}>
          <i className="mx-auto block h-3 w-3 rounded-full bg-ink shadow-[0_0_14px_rgba(255,255,255,0.5)]" />
          <span className="mono mt-1 block text-[10.5px] text-muted">ETH</span>
        </Marker>
      ))}
      {BUY_DAYS.map((d, i) => (
        <Marker key={`b${d}`} p={line} at={d / DAYS} reduce={!!reduce} top={88} drop>
          <i className="mx-auto block h-3 w-3 rotate-45 bg-ember shadow-[0_0_14px_rgba(255,95,31,0.8)]" />
          <span className="mono mt-1.5 block text-[10.5px] text-muted">{BUY_ASSET[i]}</span>
        </Marker>
      ))}
      {[0, 10, 20, 30].map((d) => (
        <span
          key={d}
          className={`mono absolute bottom-0 whitespace-nowrap text-[11px] text-faint ${d === 0 ? "" : d === DAYS ? "-translate-x-full" : "-translate-x-1/2"}`}
          style={{ left: `${(d / DAYS) * 100}%` }}
        >
          Day {d}
        </span>
      ))}
    </div>
  );
}

function Marker({ p, at, reduce, top, drop, children }: { p: MotionValue<number>; at: number; reduce: boolean; top: number; drop?: boolean; children: ReactNode }) {
  const o = useTransform(p, [at - 0.04, at], [0, 1]);
  const y = useTransform(p, [at - 0.04, at], [drop ? 14 : -14, 0]);
  return (
    <motion.span className="absolute -translate-x-1/2 text-center" style={{ left: `${at * 100}%`, top, ...(reduce ? {} : { opacity: o, y }) }}>
      {children}
    </motion.span>
  );
}

/** The burn cube lifts and turns slowly as the section passes. */
export function BurnCube() {
  const reduce = useReducedMotion();
  const { ref, progress } = usePassProgress();
  const y = useTransform(progress, [0, 1], [70, -70]);
  const rotate = useTransform(progress, [0, 1], [-7, 7]);
  const scale = useTransform(progress, [0, 0.5, 1], [0.9, 1.02, 0.96]);
  const shadow = useTransform(progress, [0, 0.5, 1], [0.2, 0.55, 0.25]);
  return (
    <div ref={ref} className="relative mx-auto mb-10 w-full max-w-[560px] lg:mb-0">
      <motion.div
        aria-hidden="true"
        className="absolute inset-x-[18%] bottom-[8%] h-[14%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(120,40,10,0.5),rgba(120,40,10,0.15)_60%,transparent)] will-change-[opacity]"
        style={reduce ? undefined : { opacity: shadow }}
      />
      <motion.div className="will-change-transform" style={reduce ? undefined : { y, rotate, scale }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/plates/burn-cube.webp"
          srcSet="/plates/burn-cube-768.webp 768w, /plates/burn-cube.webp 1024w"
          sizes="(max-width: 800px) 100vw, 640px"
          alt=""
          className="w-full [mask-image:radial-gradient(closest-side,#000_72%,transparent_100%)]"
          loading="lazy"
          draggable={false}
        />
      </motion.div>
    </div>
  );
}

/** The fee split fills as it comes into view. */
export function FeeBar() {
  const reduce = useReducedMotion();
  const { ref, progress } = useEnterProgress("55%");
  const p = useSmooth(progress);
  const a = useTransform(p, [0.1, 1], [0, 1]);
  return (
    <div ref={ref} className="mt-6">
      <div className="flex h-[10px] overflow-hidden rounded-[3px] bg-cream-ink/10">
        <motion.span className="w-[90%] origin-left bg-ember" style={reduce ? undefined : { scaleX: a }} />
        <motion.span className="w-[10%] origin-left bg-cream-ink/25" style={reduce ? undefined : { opacity: a }} />
      </div>
      <div className="mono mt-2 flex justify-between text-[12px] text-cream-muted">
        <span>90% buyback and burn</span>
        <span>10% operations</span>
      </div>
    </div>
  );
}

/** The closing chamber: the camera eases in as the section arrives. */
export function Chamber() {
  const reduce = useReducedMotion();
  const { ref, progress } = usePassProgress();
  const scale = useTransform(progress, [0, 0.55, 1], [1.38, 1.04, 1]);
  const y = useTransform(progress, [0, 1], ["-6%", "6%"]);
  const glow = useTransform(progress, [0.2, 0.6], [0, 1]);
  return (
    <div ref={ref} className="relative mx-auto w-full max-w-[600px]">
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[12%] rounded-full bg-[radial-gradient(closest-side,rgba(255,95,31,0.28),rgba(255,95,31,0.09)_55%,transparent)] will-change-[opacity]"
        style={reduce ? undefined : { opacity: glow }}
      />
      <motion.div
        className="relative overflow-hidden rounded-[14px]"
        initial={reduce ? false : { clipPath: "inset(10% 10% 10% 10% round 14px)" }}
        whileInView={{ clipPath: "inset(0% 0% 0% 0% round 14px)" }}
        viewport={{ once: true, margin: "0px 0px -10% 0px" }}
        transition={{ duration: 1.2, ease: EXPO }}
      >
        { }
        <motion.img
          src="/plates/chamber.webp"
          srcSet="/plates/chamber-640.webp 640w, /plates/chamber.webp 1024w"
          sizes="(max-width: 800px) 100vw, 640px"
          alt=""
          className="block w-full will-change-transform"
          loading="lazy"
          draggable={false}
          style={reduce ? undefined : { scale, y }}
        />
      </motion.div>
    </div>
  );
}
