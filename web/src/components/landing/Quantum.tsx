"use client";
import { motion, useReducedMotion, useTransform } from "framer-motion";
import { useEnterProgress, useSmooth } from "@/components/motion/Parallax";

/**
 * ML-DSA-44 as FIPS 204 sets it, and the hybrid order of RouteEscrow V2. No verifier address or
 * measured cost here until Neroway deploys its own verifier.
 */
const PARAMS = [
  { k: "Standard", v: "FIPS 204 · NIST · August 2024" },
  { k: "Security category", v: "2" },
  { k: "Public key", v: "1,312 bytes" },
  { k: "Signature", v: "2,420 bytes" },
  { k: "Ring", v: "n = 256 · q = 8,380,417" },
  { k: "Each order carries", v: "ECDSA + ML-DSA-44" },
];

/* A skewed lattice: every point is a whole-number mix of two basis vectors, the structure ML-DSA rests on. */
const W = 640;
const H = 400;
const O = [W / 2, H / 2] as const;
const B1 = [62, 16] as const;
const B2 = [24, 54] as const;
const at = (i: number, j: number) => [O[0] + i * B1[0] + j * B2[0], O[1] + i * B1[1] + j * B2[1]] as const;
const POINTS: { x: number; y: number; d: number }[] = [];
for (let i = -12; i <= 12; i++)
  for (let j = -10; j <= 10; j++) {
    const [x, y] = at(i, j);
    if (x > 8 && x < W - 8 && y > 8 && y < H - 8) POINTS.push({ x, y, d: Math.hypot(x - O[0], y - O[1]) / (W / 2) });
  }
/* A signature's walk across the lattice, from the origin to a point near it. */
const WALK = [[0, 0], [2, -1], [3, 1], [1, 2], [-1, 3], [-2, 1], [-3, 2], [-2, 0], [-1, -1], [1, -1]] as const;
const WALK_D = WALK.map(([i, j], n) => `${n ? "L" : "M"}${at(i, j).join(" ")}`).join(" ");
const LAST = WALK[WALK.length - 1];
const END = at(LAST[0], LAST[1]);

function Lattice() {
  const reduce = useReducedMotion();
  const { ref, progress } = useEnterProgress("35%");
  const p = useSmooth(progress);
  const draw = useTransform(p, [0.1, 0.95], [0, 1]);
  const end = useTransform(p, [0.85, 1], [0, 1]);
  return (
    <div ref={ref} className="glass relative overflow-hidden p-4 md:p-6">
      <div className="flex items-center justify-between gap-4">
        <span className="kicker text-[11px]">Module lattice</span>
        <span className="mono text-[11.5px] text-faint">k × l = 4 × 4</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 block h-auto w-full" role="img" aria-label="A lattice of points with a signature path drawn across it">
        {POINTS.map((q) => (
          <circle key={`${q.x}-${q.y}`} cx={q.x} cy={q.y} r={q.d < 0.08 ? 4 : 2.6} fill="#f4f2ee" opacity={Math.max(0.12, 0.55 - q.d * 0.45)} />
        ))}
        <line x1={O[0]} y1={O[1]} x2={O[0] + B1[0]} y2={O[1] + B1[1]} stroke="#f4f2ee" strokeOpacity={0.6} strokeWidth={2} />
        <line x1={O[0]} y1={O[1]} x2={O[0] + B2[0]} y2={O[1] + B2[1]} stroke="#f4f2ee" strokeOpacity={0.6} strokeWidth={2} />
        <text x={O[0] + B1[0] + 6} y={O[1] + B1[1] + 4} className="mono" fontSize={15} fill="#f4f2ee" fillOpacity={0.6}>
          b₁
        </text>
        <text x={O[0] + B2[0] - 4} y={O[1] + B2[1] + 16} className="mono" fontSize={15} fill="#f4f2ee" fillOpacity={0.6}>
          b₂
        </text>
        <motion.path
          d={WALK_D}
          fill="none"
          stroke="url(#pq-ember)"
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
          style={reduce ? undefined : { pathLength: draw }}
        />
        <motion.circle cx={END[0]} cy={END[1]} r={7} fill="#ff5f1f" style={reduce ? undefined : { opacity: end }} />
        <defs>
          <linearGradient id="pq-ember" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffd39a" />
            <stop offset="1" stopColor="#ff5f1f" />
          </linearGradient>
        </defs>
      </svg>
      <p className="mono mt-3 text-[11.5px] text-faint">Points from two basis vectors · a signature walks to a short vector</p>
    </div>
  );
}

const STEPS = [
  {
    t: "A second signature",
    v: "Every order your browser signs will carry an ML-DSA-44 signature next to the route's ECDSA signature, both made inside your browser from your seed.",
  },
  {
    t: "Both checked by the escrow",
    v: "The route escrow will run an order, or cancel one, only when both signatures verify on chain.",
  },
  {
    t: "Neroway's own verifier",
    v: "ML-DSA-44 checks will run in a verifier contract Neroway deploys on Robinhood Chain, Arbitrum and Base.",
  },
];

/** The lattice, the parameter table and the three steps of the post-quantum order work. */
export function QuantumBody() {
  return (
    <>
      <div className="mt-14 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Lattice />
        <div className="glass p-5 md:p-7">
          <div className="flex items-center justify-between gap-4">
            <span className="kicker text-[11px]">ML-DSA-44</span>
            <span className="chip text-ember-soft">Coming soon</span>
          </div>
          <ul className="rows mt-4 text-[14px]">
            {PARAMS.map((x) => (
              <li key={x.k} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[auto_1fr] sm:gap-4">
                <span className="text-muted">{x.k}</span>
                <span className="mono text-[12.5px] sm:text-right">{x.v}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <ol className="mt-6 grid gap-4 lg:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.t} className="glass p-5 md:p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="mono text-[12px] text-muted">{String(i + 1).padStart(2, "0")}</span>
              <span className="chip text-ember-soft">Coming soon</span>
            </div>
            <h3 className="mt-3 text-[20px] font-medium tracking-[-0.02em]">{s.t}</h3>
            <p className="mt-2 text-[14.5px] text-muted">{s.v}</p>
          </li>
        ))}
      </ol>
    </>
  );
}
