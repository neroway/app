"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

const LINES = ["neroway", "making route keys in this browser", "deriving W1", "deriving W2a · W2b · W2c", "planner ready"];

/** First-load moment: under 2.4 s, once per session, skippable, absent under reduced motion. */
export function BootLog() {
  const [show, setShow] = useState(false);
  const [n, setN] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (sessionStorage.getItem("nw-boot")) return;
    sessionStorage.setItem("nw-boot", "1");
    const open = requestAnimationFrame(() => setShow(true));
    const timers = LINES.map((_, i) => setTimeout(() => setN(i + 1), 180 + i * 330));
    const done = setTimeout(() => setShow(false), 2300);
    const skip = () => setShow(false);
    window.addEventListener("keydown", skip, { once: true });
    window.addEventListener("pointerdown", skip, { once: true });
    window.addEventListener("wheel", skip, { once: true, passive: true });
    return () => {
      cancelAnimationFrame(open);
      timers.forEach(clearTimeout);
      clearTimeout(done);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("wheel", skip);
    };
  }, []);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-[80] grid place-items-center bg-obsidian"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, filter: "blur(6px)" }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          aria-hidden="true"
        >
          <div className="mono w-[min(420px,86vw)] text-[13px]">
            {LINES.slice(0, n).map((l, i) => (
              <motion.div key={l} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex justify-between py-1">
                <span className={i === 0 ? "text-[15px] text-ink" : "text-muted"}>{i === 0 ? l : `› ${l}`}</span>
                {i > 0 && <span className="text-mint">ok</span>}
              </motion.div>
            ))}
            <div className="mt-4 h-[2px] overflow-hidden rounded bg-white/10">
              <motion.div className="h-full bg-ember" initial={{ width: "0%" }} animate={{ width: `${(n / LINES.length) * 100}%` }} transition={{ duration: 0.3 }} />
            </div>
            <p className="mt-3 text-[11px] text-faint">Press any key to skip</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
