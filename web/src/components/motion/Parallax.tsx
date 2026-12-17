"use client";
import { useRef, type CSSProperties, type ReactNode } from "react";
import { motion, useReducedMotion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useMedia, useTrackedProgress } from "./scroll";

/** Progress of an element through the viewport: 0 as its top enters from below, 1 as its bottom leaves at the top. */
export function usePassProgress() {
  const ref = useRef<HTMLDivElement>(null);
  return { ref, progress: useTrackedProgress(ref, "pass") };
}

/** Progress of an element entering: 0 as its top enters from below, 1 as its top reaches the given viewport line. */
export function useEnterProgress(line = "center") {
  const ref = useRef<HTMLDivElement>(null);
  return { ref, progress: useTrackedProgress(ref, "enter", line === "center" ? 0.5 : parseFloat(line) / 100) };
}

/**
 * A plate inside a mask. The picture is larger than the frame and travels against the scroll, so it reads as further
 * away than the page; the frame opens from a slight inset the first time it enters.
 */
export function ParallaxPlate({
  src,
  srcSet,
  sizes,
  className = "",
  frameStyle,
  travel = 9,
  zoom = 1.16,
  rounded = "rounded-[14px]",
  overlay,
  children,
}: {
  src: string;
  srcSet?: string;
  sizes?: string;
  className?: string;
  frameStyle?: CSSProperties;
  travel?: number;
  zoom?: number;
  rounded?: string;
  /** Drawn over the picture and moved with it, in the picture's own frame (light that belongs to the plate). */
  overlay?: ReactNode;
  children?: ReactNode;
}) {
  const reduce = useReducedMotion();
  const { ref, progress } = usePassProgress();
  const y = useTransform(progress, [0, 1], [`-${travel}%`, `${travel}%`]);
  const scale = useTransform(progress, [0, 0.5, 1], [zoom + 0.06, zoom, zoom + 0.02]);
  return (
    <motion.div
      ref={ref}
      className={`relative overflow-hidden ${rounded} ${className}`}
      style={frameStyle}
      initial={reduce ? false : { clipPath: "inset(7% 5% 7% 5% round 14px)", opacity: 0.4 }}
      whileInView={{ clipPath: "inset(0% 0% 0% 0% round 14px)", opacity: 1 }}
      viewport={{ once: true, margin: "0px 0px -12% 0px" }}
      transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
    >
      <motion.div className="relative h-full w-full will-change-transform" style={reduce ? undefined : { y, scale }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} srcSet={srcSet} sizes={sizes} alt="" loading="lazy" draggable={false} className="block h-full w-full select-none object-cover" />
        {overlay}
      </motion.div>
      {children}
    </motion.div>
  );
}

/** Moves its children against the scroll by `speed` (px per viewport of travel, negative rises faster). */
export function Depth({ speed = 60, className = "", children, style }: { speed?: number; className?: string; children: ReactNode; style?: CSSProperties }) {
  const reduce = useReducedMotion();
  // Under 768 px items sit two to a row or stacked close; different speeds there read as a broken grid, not depth.
  const wide = useMedia("(min-width: 768px)");
  const { ref, progress } = usePassProgress();
  const y = useTransform(progress, [0, 1], [speed, -speed]);
  return (
    <motion.div ref={ref} className={`${wide ? "will-change-transform " : ""}${className}`} style={reduce || !wide ? style : { ...style, y }}>
      {children}
    </motion.div>
  );
}

/** One reveal per section: the block rises out of a soft mask the first time it enters. */
export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 34 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -10% 0px" }}
      transition={{ duration: 0.9, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** Headline lines that slide up out of their own line box, one after another. */
export function RevealLines({ lines, className = "" }: { lines: ReactNode[]; className?: string }) {
  const reduce = useReducedMotion();
  // The observer watches the wrapper, which never moves. Watching each line would miss a line that wraps on a phone:
  // pushed down by its own height, it sits wholly inside its clip and never counts as visible.
  return (
    <motion.span className={className} initial={reduce ? false : "hidden"} whileInView="shown" viewport={{ once: true, margin: "0px 0px -8% 0px" }}>
      {lines.map((l, i) => (
        <span key={i} className="block overflow-hidden pb-[0.08em]">
          <motion.span
            className="block"
            variants={{
              hidden: { y: "105%" },
              shown: { y: "0%", transition: { duration: 0.95, delay: i * 0.09, ease: [0.16, 1, 0.3, 1] } },
            }}
          >
            {l}
          </motion.span>
        </span>
      ))}
    </motion.span>
  );
}

/**
 * An ember glow placed where the section's focal object sits, drifting slower than the page. On screens under 1024 px
 * it stays put: a section-sized layer moving every frame costs a phone more than the drift is worth.
 */
export function SectionGlow({ x, y, size = 62, light = false }: { x: string; y: string; size?: number; light?: boolean }) {
  const reduce = !useMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)");
  const { ref, progress } = usePassProgress();
  const ty = useTransform(progress, [0, 1], [-90, 90]);
  const o = useTransform(progress, [0, 0.35, 0.65, 1], [0, 1, 1, 0]);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <motion.div
        className={`absolute inset-0 ${reduce ? "" : "will-change-[transform,opacity]"}`}
        style={{
          y: reduce ? 0 : ty,
          opacity: reduce ? 1 : o,
          background: `radial-gradient(${size}% ${size * 0.9}% at ${x} ${y}, ${light ? "rgba(255,95,31,0.13)" : "rgba(255,95,31,0.12)"}, transparent 70%)`,
        }}
      />
    </div>
  );
}

/** Smoothed copy of a progress value, for scroll-linked parts that should feel weighted. */
export function useSmooth(v: MotionValue<number>) {
  return useSpring(v, { stiffness: 120, damping: 28, mass: 0.4 });
}
