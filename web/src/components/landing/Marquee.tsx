"use client";
import { useRef, type ReactNode } from "react";
import { motion, useAnimationFrame, useInView, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity } from "framer-motion";
import { pageY } from "@/components/motion/scroll";
import { AssetMark } from "@/components/AssetMark";

const FACTS = [
  "Keys made in your browser",
  "Robinhood Chain",
  "Arbitrum",
  "Base",
  "Monero in the middle",
  "ETH",
  "USDG",
  "USDe",
  "NVDA",
  "AAPL",
  "SPY",
  "PONS",
  "CASHCAT",
  "USDC",
  "Split into 1 to 4 wallets",
  "Payouts on a schedule",
  "Fees up to 0.9%",
  "Post-quantum order signatures coming soon",
  "90% of fees buy back and burn",
];

const STATES = ["Signed", "Exchange in", "W1 confirmed", "Split sent", "W2 confirmed", "Exchange out", "Paid"];

const wrap = (min: number, max: number, v: number) => {
  const r = max - min;
  return ((((v - min) % r) + r) % r) + min;
};

/** A row that drifts on its own and speeds up, or turns around, with the scroll. */
function Track({ children, base }: { children: ReactNode; base: number }) {
  const reduce = useReducedMotion();
  const x0 = useMotionValue(0);
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { margin: "120px 0px" });
  const v = useSpring(useVelocity(pageY), { damping: 50, stiffness: 400 });
  const factor = useTransform(v, [0, 1000], [0, 4], { clamp: false });
  const x = useTransform(x0, (b) => `${wrap(-50, 0, b)}%`);
  const dir = useRef(1);
  useAnimationFrame((_, delta) => {
    // nothing to draw while the band is off screen
    if (reduce || !inView) return;
    const f = factor.get();
    if (f < 0) dir.current = -1;
    else if (f > 0) dir.current = 1;
    let move = dir.current * base * (delta / 1000);
    move += move * Math.abs(f);
    x0.set(x0.get() + move);
  });
  return (
    <motion.div ref={box} className="flex w-max will-change-transform" style={{ x }}>
      <div className="flex shrink-0 items-center">{children}</div>
      <div className="flex shrink-0 items-center" aria-hidden="true">
        {children}
      </div>
    </motion.div>
  );
}

export function Marquee() {
  return (
    <div className="relative overflow-hidden border-y border-line bg-[#0b0b0d]" aria-label="Product facts">
      <div className="py-4">
        <Track base={-1.6}>
          {FACTS.map((f) => (
            <span key={f} className="mono flex items-center whitespace-nowrap px-6 text-[12.5px] uppercase tracking-[0.14em] text-muted">
              <span className="mr-6 h-[5px] w-[5px] rotate-45 bg-ember/80" aria-hidden="true" />
              <AssetMark symbol={f} size={18} className="mr-2.5" />
              {f}
            </span>
          ))}
        </Track>
      </div>
      <div className="border-t border-line py-5" aria-hidden="true">
        <Track base={1.1}>
          {STATES.map((s, i) => (
            <span key={s} className="flex items-center whitespace-nowrap px-8 text-[clamp(40px,6vw,88px)] font-medium leading-none tracking-[-0.045em]">
              <span className={i % 2 ? "text-ink" : "text-transparent [-webkit-text-stroke:1px_rgba(237,235,230,0.35)]"}>{s}</span>
              <span className="ml-16 inline-block h-[0.2em] w-[0.2em] rounded-full bg-ember shadow-[0_0_24px_#ff5f1f]" />
            </span>
          ))}
        </Track>
      </div>
    </div>
  );
}
