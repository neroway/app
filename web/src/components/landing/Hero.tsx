"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { useTrackedProgress } from "@/components/motion/scroll";
import { computeScore, type ScoreInput } from "@/lib/score";
import { ROUTE_STEPS } from "@/lib/route";
import { ScoreRing } from "./ScoreRing";
import { AssetMark } from "@/components/AssetMark";

/** The route the hero draws: three W2s, first payout after 6 to 24 h, payouts spread, fresh addresses, one scheduled stock buy. */
const HERO_ROUTE: ScoreInput = {
  exactAmount: false,
  split: 3,
  delay: "6to24h",
  spread: true,
  destinationHistory: false,
  sameAsSource: false,
  scheduled: true,
};

/* Geometry in the plate's own pixels (hero-sculpture.png, 1536x1024). */
// Centrelines of the glass in the plate (1536 x 1024), measured from the image column by column and fitted to within
// 1 px, so the light runs inside the tubes: in through the source tube, across the W1 sphere, out through the three
// W2 tubes into their capsules.
const IN = "M 20 661 L 350 661 C 400 661 420 646 470 645 L 590 642";
const OUT = [
  "M 590 642 C 690 642 720 589 800 589 L 850 588 C 940 588 955 469 1095 469 L 1335 468",
  "M 590 642 C 690 642 720 646 800 646 L 1100 646 L 1335 644",
  "M 590 642 C 690 642 720 707 800 707 L 850 707 C 940 707 955 806 1095 806 L 1335 806",
];
const HOLD_X = 1090; // where each W2 bead waits

const PAYOUTS = [
  { asset: "ETH", note: "Fresh address · now" },
  { asset: "USDG", note: "Fresh address · now" },
  { asset: "NVDA", note: "Fresh address · scheduled buy" },
];

const LOOP = 24; // seconds
// step start times inside the loop, one per ROUTE_STEPS entry
const T = [0, 1.6, 4.8, 8.6, 10.6, 14.4, 19.2];

const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3));

export function Hero() {
  const reduce = useReducedMotion();
  const result = computeScore(HERO_ROUTE);
  const stageRef = useRef<HTMLDivElement>(null);
  const inRef = useRef<SVGPathElement>(null);
  const outRefs = useRef<(SVGPathElement | null)[]>([]);
  const trailIn = useRef<SVGPathElement>(null);
  const trailOut = useRef<(SVGPathElement | null)[]>([]);
  const beadIn = useRef<SVGGElement>(null);
  const beads = useRef<(SVGGElement | null)[]>([]);
  const glow = useRef<SVGCircleElement>(null);
  const confirm = useRef<HTMLSpanElement>(null);
  const [step, setStep] = useState(reduce ? 6 : 0);

  // Scroll depth: the plate falls behind the page, the copy and panels rise faster, embers pass in front.
  const scrollYProgress = useTrackedProgress(stageRef, "leave");
  const plateY = useTransform(scrollYProgress, [0, 1], ["0%", "18%"]);
  const plateScale = useTransform(scrollYProgress, [0, 1], [1, 1.09]);
  const copyY = useTransform(scrollYProgress, [0, 1], [0, -170]);
  const copyO = useTransform(scrollYProgress, [0, 0.42], [1, 0]);
  const panelY = useTransform(scrollYProgress, [0, 1], [0, -120]);
  const stripY = useTransform(scrollYProgress, [0, 1], [0, -60]);
  const shade = useTransform(scrollYProgress, [0, 0.9], [0, 0.72]);
  const motesNear = useTransform(scrollYProgress, [0, 1], [0, -460]);
  const motesMid = useTransform(scrollYProgress, [0, 1], [0, -240]);
  const motesFar = useTransform(scrollYProgress, [0, 1], [0, -90]);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const pIn = inRef.current;
    const pOut = outRefs.current;
    if (!pIn || pOut.some((p) => !p)) return;
    const lenIn = pIn.getTotalLength();
    const lens = pOut.map((p) => p!.getTotalLength());
    // length at which each out-path reaches HOLD_X
    const hold = pOut.map((p, i) => {
      let lo = 0;
      let hi = lens[i];
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (p!.getPointAtLength(mid).x < HOLD_X) lo = mid;
        else hi = mid;
      }
      return lo;
    });
    const place = (g: SVGGElement | null, p: SVGPathElement, l: number, o: number) => {
      if (!g) return;
      const pt = p.getPointAtLength(l);
      g.setAttribute("transform", `translate(${pt.x} ${pt.y})`);
      g.style.opacity = String(o);
    };
    const setTrail = (el: SVGPathElement | null, total: number, l: number) => {
      if (!el) return;
      el.style.strokeDasharray = `${total}`;
      el.style.strokeDashoffset = `${total - l}`;
    };

    const draw = (t: number) => {
      // inlet bead and trail
      const a = ease((t - T[1]) / (T[2] - T[1] - 0.2));
      place(beadIn.current, pIn, a * lenIn, t < T[3] ? 1 : 0);
      setTrail(trailIn.current, lenIn, a * lenIn);
      // W1 glow and confirmations
      const fill = ease((t - T[2]) / (T[3] - T[2]));
      if (glow.current) glow.current.style.opacity = String(0.15 + 0.75 * (t >= T[2] ? (t < T[6] ? 1 : 0.6) : a * 0.4));
      if (confirm.current) confirm.current.style.transform = `scaleX(${t >= T[2] ? fill : 0})`;
      // three W2 beads, each with its own small delay
      pOut.forEach((p, i) => {
        const stagger = i * 0.45;
        const s1 = ease((t - T[3] - stagger * 0.4) / (T[4] - T[3]));
        const s2 = ease((t - T[5] - stagger) / (T[6] - T[5] - 1.2));
        const l = t < T[5] ? s1 * hold[i] : hold[i] + s2 * (lens[i] - hold[i]);
        place(beads.current[i], p!, l, t >= T[3] ? (t > LOOP - 0.6 ? 0 : 1) : 0);
        setTrail(trailOut.current[i], lens[i], t >= T[3] ? l : 0);
      });
    };

    if (reduce) {
      draw(T[6] + 3);
      return;
    }
    let raf = 0;
    let start = performance.now();
    let pausedAt: number | null = null;
    let visible = true;
    let lastStep = -1;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      // embers stop floating while the hero is off screen
      if (stageRef.current) stageRef.current.dataset.off = visible ? "" : "1";
      if (!visible) pausedAt = performance.now();
      else if (pausedAt !== null) {
        start += performance.now() - pausedAt;
        pausedAt = null;
      }
    });
    if (stageRef.current) io.observe(stageRef.current);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) return;
      const t = ((now - start) / 1000) % LOOP;
      draw(t);
      let s = 0;
      for (let i = 0; i < T.length; i++) if (t >= T[i]) s = i;
      if (s !== lastStep) {
        lastStep = s;
        setStep(s);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [reduce]);

  const onMove = (e: React.PointerEvent) => {
    if (reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTilt({ x: ((e.clientX - r.left) / r.width - 0.5) * 2, y: ((e.clientY - r.top) / r.height - 0.5) * 2 });
  };

  return (
    <section className="relative overflow-hidden bg-obsidian" aria-labelledby="hero-title" style={{ containerType: "inline-size" }}>
      {/*
        From xl the hero fills the screen edge to edge: the stage is one screen tall (never taller than the plate), the
        composition sits in a frame with the plate's own 3:2 shape, centred, and the plate's outer columns are stretched
        out to both edges of the page, so the source tube runs in from the left edge and nothing is cropped.
      */}
      <div
        ref={stageRef}
        onPointerMove={onMove}
        onPointerLeave={() => setTilt({ x: 0, y: 0 })}
        className="hero-stage relative pt-[92px] xl:h-[min(66.667cqw,max(100svh,760px))] xl:pt-0"
      >
      <div
        className="max-xl:contents xl:absolute xl:inset-y-0 xl:left-1/2 xl:w-[min(100cqw,max(150svh,1140px))] xl:-translate-x-1/2"
        style={{ containerType: "inline-size" }}
      >
        {/* Copy: in flow on small screens, over the empty top-left of the plate from xl */}
        <motion.div
          className="relative z-20 flex flex-col px-5 md:px-8 xl:absolute xl:left-[3.2%] xl:top-[9.4%] xl:px-0"
          style={reduce ? undefined : { y: copyY, opacity: copyO }}
        >
          <h1 id="hero-title" className="display text-[52px] sm:text-[68px] xl:text-[5.3cqw]">
            {["Send money privately", "through Monero."].map((l, i) => (
              <span key={l} className="block overflow-hidden pb-[0.06em]">
                <motion.span
                  className="block"
                  initial={reduce ? false : { y: "108%" }}
                  animate={{ y: "0%" }}
                  transition={{ duration: 1.1, delay: 0.25 + i * 0.12, ease: [0.16, 1, 0.3, 1] }}
                >
                  {l}
                </motion.span>
              </span>
            ))}
          </h1>
          <p className="mt-5 max-w-[40ch] text-[17px] text-muted xl:mt-[1.5cqw] xl:max-w-[33cqw] xl:text-[max(15px,1.15cqw)]">
            Your ETH, dollars or stock tokens pass through two Monero wallets that only your browser holds, then land at
            fresh addresses, now or on a schedule. No transaction on chain runs from your wallet to theirs.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 xl:mt-[1.6cqw]">
            <Link href="/route/" className="btn btn-light">
              Start a route
            </Link>
            <a href="#what" className="btn btn-ghost">
              How it works
            </a>
          </div>
          {/* Under the buttons on small screens; above the headline from xl, where the sphere and its inlet tube sit below them. */}
          <p className="mono mt-5 text-[12px] tracking-[0.04em] text-faint xl:order-first xl:mb-[1.1cqw] xl:mt-0">
            Robinhood Chain · Arbitrum · Base · Fees up to 0.9%
          </p>
        </motion.div>

        {/* The plate and the live route */}
        {/* Under xl the plate follows the copy: its empty dark top slides up behind the copy and fades in from the page,
            so there is no seam and no empty band before the glass. */}
        <div className="relative -mt-[15%] aspect-[1536/1024] w-full lg:-mt-[21%] [mask-image:linear-gradient(to_bottom,transparent,#000_30%)] xl:absolute xl:inset-0 xl:mt-0 xl:[mask-image:none]">
          <motion.div className="absolute inset-0 will-change-transform" style={reduce ? undefined : { y: plateY, scale: plateScale }}>
          <motion.div
            className="absolute inset-0"
            initial={reduce ? false : { opacity: 0, scale: 1.05 }}
            animate={{ x: tilt.x * -6, rotateX: tilt.y * 0.6, opacity: 1, scale: 1 }}
            transition={{ type: "spring", stiffness: 60, damping: 20, opacity: { duration: 1.4 }, scale: { duration: 1.8, ease: [0.16, 1, 0.3, 1] } }}
          >
            <div
              aria-hidden="true"
              className="absolute right-[calc(100%-1px)] top-0 hidden h-full w-[calc((100vw-100%)/2+32px)] bg-[url(/plates/hero-edge-l.webp)] bg-[length:100%_100%] [mask-image:linear-gradient(to_left,#000_45%,rgba(0,0,0,0.45))] xl:block"
            />
            <div
              aria-hidden="true"
              className="absolute left-[calc(100%-1px)] top-0 hidden h-full w-[calc((100vw-100%)/2+32px)] bg-[url(/plates/hero-edge-r.webp)] bg-[length:100%_100%] [mask-image:linear-gradient(to_right,#000_25%,rgba(0,0,0,0.15))] xl:block"
            />
            <picture>
              <source media="(max-width: 800px)" srcSet="/plates/hero-sculpture-768.webp" />
              <img
                src="/plates/hero-sculpture.webp"
                alt=""
                className="absolute inset-0 h-full w-full select-none object-cover"
                draggable={false}
                fetchPriority="high"
              />
            </picture>
            {/* soft seams on the floor where the picture meets its stretched edges (xl, where the edges show) */}
            <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 hidden h-[25%] w-[7%] bg-gradient-to-r from-[#050404] to-transparent xl:block" />
            <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 hidden h-[25%] w-[3.5%] bg-gradient-to-l from-[#050505] to-transparent xl:block" />
            <div className="drift" />
            <svg viewBox="0 0 1536 1024" className="absolute inset-0 h-full w-full" aria-hidden="true">
              <defs>
                <radialGradient id="bead" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fff7e8" />
                  <stop offset="45%" stopColor="#ffd39a" />
                  <stop offset="100%" stopColor="#ff5f1f" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="w1glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#ff8a3c" stopOpacity="0.9" />
                  <stop offset="60%" stopColor="#ff5f1f" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#ff5f1f" stopOpacity="0" />
                </radialGradient>
                <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="5" />
                </filter>
              </defs>
              <circle ref={glow} cx="590" cy="642" r="180" fill="url(#w1glow)" style={{ mixBlendMode: "screen", opacity: 0.2 }} />
              <path ref={inRef} d={IN} fill="none" stroke="none" />
              {OUT.map((d, i) => (
                <path key={i} ref={(el) => { outRefs.current[i] = el; }} d={d} fill="none" stroke="none" />
              ))}
              <path ref={trailIn} d={IN} fill="none" stroke="#ff7a35" strokeWidth="10" strokeLinecap="round" filter="url(#soft)" opacity="0.55" />
              {OUT.map((d, i) => (
                <path
                  key={i}
                  ref={(el) => { trailOut.current[i] = el; }}
                  d={d}
                  fill="none"
                  stroke="#ff7a35"
                  strokeWidth="7"
                  strokeLinecap="round"
                  filter="url(#soft)"
                  opacity="0.6"
                  style={{ strokeDasharray: 2000, strokeDashoffset: 2000 }}
                />
              ))}
              <g ref={beadIn} style={{ opacity: 0 }}>
                <circle r="34" fill="url(#bead)" opacity="0.55" />
                <circle r="13" fill="url(#bead)" />
              </g>
              {OUT.map((_, i) => (
                <g key={i} ref={(el) => { beads.current[i] = el; }} style={{ opacity: 0 }}>
                  <circle r="24" fill="url(#bead)" opacity="0.5" />
                  <circle r="9" fill="url(#bead)" />
                </g>
              ))}
            </svg>

          {/* Labels: small glass tags beside the glass, never over the busy parts; they move with the plate */}
          <div className="pointer-events-none absolute inset-0 hidden md:block" style={{ containerType: "inline-size" }}>
            <Tag x={2.2} y={76} kicker="Source" text="ETH · Robinhood Chain" lit={step >= 0} />
            <Tag x={38.4} y={85} center kicker="W1 · Monero" text="Keys made in this browser" lit={step >= 2}>
              <span className="mt-1.5 block h-[3px] w-full overflow-hidden rounded bg-white/10">
                <span ref={confirm} className="block h-full w-full origin-left bg-ember" style={{ transform: "scaleX(0)" }} />
              </span>
            </Tag>
            {["W2a", "W2b", "W2c"].map((w, i) => (
              <Tag key={w} x={70.9} y={[41.4, 59.2, 74.8][i]} center small text={w} lit={step >= 4} />
            ))}
            {PAYOUTS.map((p, i) => (
              <Tag key={p.asset} x={91.6} y={[52, 69.6, 86][i]} right kicker={p.asset} mark text={p.note} lit={step >= 6} />
            ))}
          </div>
          </motion.div>
          </motion.div>
          {!reduce && (
            <>
              <Motes y={motesFar} seed={3} count={16} size={[2, 5]} opacity={0.55} />
              <Motes y={motesMid} seed={11} count={10} size={[4, 9]} opacity={0.5} />
              <Motes y={motesNear} seed={29} count={6} size={[22, 52]} opacity={0.3} soft />
            </>
          )}
          <motion.div className="pointer-events-none absolute inset-0 bg-obsidian xl:-inset-x-[100%]" style={{ opacity: reduce ? 0 : shade }} aria-hidden="true" />
        </div>

        {/* Score panel: top-right on xl, under the plate below that */}
        <motion.div
          className="relative z-20 mx-5 mt-6 md:mx-8 xl:absolute xl:right-[3%] xl:top-[8.6%] xl:m-0 xl:w-[27.5%]"
          style={reduce ? undefined : { y: panelY }}
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1, delay: 0.7, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="glass glass-blur glass-ember p-5 xl:p-[1.3cqw]">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="kicker whitespace-nowrap text-[11px]">Linkability · this route</span>
              <span className="mono whitespace-nowrap text-[11px] text-faint">Lower is better</span>
            </div>
            <div className="mt-4 flex gap-4 xl:mt-[0.9cqw]">
              <ScoreRing score={result.score} band={result.band} size={104} />
              <ul className="flex-1 text-[12px]">
                {result.factors.map((f) => (
                  <li key={f.id} className="flex items-baseline justify-between gap-3 py-[2px]">
                    <span className={f.points ? "text-ink" : "text-faint"}>{f.label}</span>
                    <span className={`mono ${f.points ? "text-ember-soft" : "text-faint"}`}>{f.points ? `+${f.points}` : "0"}</span>
                  </li>
                ))}
              </ul>
            </div>
            {result.suggestion && (
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[13px]">
                <span className="text-muted">Best change</span>
                <span>
                  {result.suggestion.label} <span className="mono text-mint">−{result.suggestion.saves}</span>
                </span>
              </div>
            )}
          </div>
        </motion.div>

        {/* Route state strip */}
        <motion.div
          className="relative z-20 mx-5 mb-10 mt-4 md:mx-8 xl:absolute xl:bottom-[2.6%] xl:left-[3%] xl:right-[3%] xl:m-0"
          style={reduce ? undefined : { y: stripY }}
        >
          <ol className="glass glass-blur flex items-stretch overflow-x-auto px-2 py-2" aria-label="Route progress">
            {ROUTE_STEPS.map((s, i) => (
              <li key={s.label} className="flex min-w-[110px] flex-1 items-center gap-2.5 px-3 py-1.5" aria-current={i === step ? "step" : undefined}>
                <span
                  className={`grid h-[18px] w-[18px] flex-none place-items-center rounded-full border transition-colors duration-500 ${
                    i < step ? "border-mint bg-mint/15" : i === step ? "border-ember bg-ember/20 shadow-[0_0_12px_#ff5f1f]" : "border-white/15"
                  }`}
                >
                  {i < step && (
                    <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
                      <path d="M1.5 5.2 4 7.5 8.5 2.5" fill="none" stroke="#56e0b0" strokeWidth="1.6" />
                    </svg>
                  )}
                </span>
                <span className={`whitespace-nowrap text-[13px] transition-colors ${i <= step ? "text-ink" : "text-faint"}`}>{s.label}</span>
              </li>
            ))}
          </ol>
        </motion.div>
      </div>
      </div>
    </section>
  );
}

/** Ember motes at one depth: deterministic positions, a slow float, and their own scroll speed. */
function Motes({ y, seed, count, size, opacity, soft }: { y: MotionValue<number>; seed: number; count: number; size: [number, number]; opacity: number; soft?: boolean }) {
  const dots = moteField(seed, count, size);
  return (
    <motion.div className="pointer-events-none absolute inset-0 z-10 will-change-transform xl:-inset-x-[40%]" style={{ y, opacity }} aria-hidden="true">
      {dots.map((m, i) => (
        <span
          key={i}
          className={`mote absolute rounded-full ${soft ? "mote-soft" : ""}`}
          style={{
            left: `${m.left}%`,
            top: `${m.top}%`,
            width: m.d,
            height: m.d,
            animationDuration: `${m.dur}s`,
            animationDelay: `${m.delay}s`,
          }}
        />
      ))}
    </motion.div>
  );
}

function Tag({
  x,
  y,
  kicker,
  text,
  lit,
  center,
  right,
  small,
  mark,
  children,
}: {
  x: number;
  y: number;
  kicker?: string;
  text: string;
  lit: boolean;
  center?: boolean;
  right?: boolean;
  small?: boolean;
  /** Show the kicker's asset mark (payout tags). */
  mark?: boolean;
  children?: React.ReactNode;
}) {
  const tx = center ? "-50%" : right ? "-100%" : "0";
  return (
    <div
      className={`absolute rounded-[8px] border bg-[#0c0c0f]/88 transition-[border-color,opacity] duration-700 ${
        lit ? "border-white/20 opacity-100" : "border-white/8 opacity-60"
      } ${small ? "px-2.5 py-1" : "px-3 py-2"}`}
      style={{ left: `${x}%`, top: `${y}%`, transform: `translate(${tx}, -50%)` }}
    >
      {kicker && (
        <span className="kicker flex items-center gap-1.5 text-[10px] leading-none">
          {mark && <AssetMark symbol={kicker} size={14} className="rounded-[3px]" />}
          {kicker}
        </span>
      )}
      <span className={`mono block whitespace-nowrap ${small ? "text-[12px]" : "mt-1 text-[12px]"} ${lit ? "text-ink" : "text-muted"}`}>{text}</span>
      {children}
    </div>
  );
}

/** Deterministic mote positions from a seed (Park-Miller), so server and browser draw the same field. */
function moteField(seed: number, count: number, size: [number, number]) {
  const out: { left: number; top: number; d: number; dur: number; delay: number }[] = [];
  let x = seed;
  const next = () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    out.push({ left: 4 + next() * 92, top: 18 + next() * 80, d: size[0] + next() * (size[1] - size[0]), dur: 7 + next() * 9, delay: -next() * 10 });
  }
  return out;
}
