"use client";
import { useRef } from "react";
import { motion, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { Section } from "@/components/landing/Section";
import { Reveal } from "@/components/motion/Parallax";
import { useTrackedProgress } from "@/components/motion/scroll";

const STEPS = [
  {
    title: "Swap in",
    text: "Pick ETH, a dollar token or a stock token on Robinhood Chain, Arbitrum or Base. An exchange swaps it to Monero and pays W1, a Monero wallet your browser just made.",
    path: "your wallet → exchange → W1",
  },
  {
    title: "Cross Monero",
    text: "W1 waits for its confirmations and a random delay, then splits into one to four W2 wallets. Only your browser holds the keys to each of them.",
    path: "W1 → W2a to W2d",
  },
  {
    title: "Swap out",
    text: "Each W2 swaps out through an exchange to an address you chose: coins or dollars now, payouts on a schedule, or stock token buys.",
    path: "W2 → exchange → fresh address",
  },
];

const USES = ["Pay someone privately", "Split one payment across several wallets", "Pay out every day or every week", "Buy stock tokens on a schedule"];

/** FIG 01: the whole product in three plain steps, before the detailed state sequence. */
export function Intro() {
  return (
    <Section
      id="what"
      fig={1}
      name="WHAT NEROWAY DOES"
      title={["What Neroway does,", "in three steps."]}
      lead="Neroway sends money from your wallet to the addresses you choose by way of Monero, a network that keeps amounts and addresses private. No transaction on chain runs from your wallet to theirs, and Neroway holds none of the money on the way."
      glow={{ x: "50%", y: "40%", size: 80 }}
    >
      <Steps />
      <Reveal className="mt-16 border-t border-line pt-6">
        <p className="fig">Use it to</p>
        <ul className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {USES.map((u) => (
            <li key={u} className="flex items-baseline gap-3 text-[17px]">
              <span className="h-[6px] w-[6px] flex-none translate-y-[-2px] rotate-45 bg-ember" aria-hidden="true" />
              {u}
            </li>
          ))}
        </ul>
      </Reveal>
    </Section>
  );
}

/** Three steps on one rail: the line fills and each node lights as the reader passes it. */
function Steps() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const progress = useTrackedProgress(ref, "enter", 0.4);
  return (
    <div ref={ref} className="relative mt-14">
      <div className="pointer-events-none absolute left-0 right-0 top-[9px] hidden h-[2px] bg-white/10 md:block" aria-hidden="true">
        <motion.div className="h-full origin-left bg-gradient-to-r from-ember to-ember-soft" style={{ scaleX: reduce ? 1 : progress }} />
      </div>
      <ol className="relative grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
        {STEPS.map((s, i) => (
          <Step key={s.title} i={i} step={s} progress={progress} reduce={!!reduce} />
        ))}
      </ol>
    </div>
  );
}

function Step({ i, step, progress, reduce }: { i: number; step: (typeof STEPS)[number]; progress: MotionValue<number>; reduce: boolean }) {
  const at = i / 3;
  const lit = useTransform(progress, [at, at + 0.08], [0, 1]);
  return (
    <li className="relative">
      <span className="relative grid h-5 w-5 place-items-center rounded-full border border-white/20 bg-obsidian">
        <motion.span className="h-2.5 w-2.5 rounded-full bg-ember shadow-[0_0_14px_#ff5f1f]" style={{ opacity: reduce ? 1 : lit }} />
      </span>
      <span className="mono mt-5 block text-[12px] text-faint">{String(i + 1).padStart(2, "0")} / 03</span>
      <h3 className="mt-2 text-[clamp(26px,2.4vw,34px)] font-medium leading-tight tracking-[-0.03em]">{step.title}</h3>
      <p className="mt-3 max-w-[38ch] text-[16.5px] text-muted">{step.text}</p>
      <p className="mono mt-5 text-[12.5px] text-ember-soft">{step.path}</p>
    </li>
  );
}
