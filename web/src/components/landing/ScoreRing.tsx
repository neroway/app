"use client";
import { motion } from "framer-motion";
import type { Band } from "@/lib/score";

export const BAND_COLOR: Record<Band, string> = { Strong: "#56e0b0", Fair: "#f2b33d", Weak: "#ff6b6b" };

/** Ring gauge. A lower score is a better route, so the ring fills with what is left: 100 minus the score. */
export function ScoreRing({ score, band, size = 120, light = false }: { score: number; band: Band; size?: number; light?: boolean }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const fill = (100 - score) / 100;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke={light ? "rgb(20 18 20 / 0.1)" : "rgb(255 255 255 / 0.08)"} strokeWidth="6" />
        <motion.circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={BAND_COLOR[band]}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - fill) }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          style={{ filter: `drop-shadow(0 0 6px ${BAND_COLOR[band]}66)` }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="mono font-medium leading-none tracking-[-0.04em]" style={{ fontSize: size * 0.34 }}>
            {score}
          </div>
          <div className="mt-1 text-[13px] font-medium" style={{ color: BAND_COLOR[band], fontSize: Math.max(11, size * 0.12) }}>
            {band}
          </div>
        </div>
      </div>
    </div>
  );
}
