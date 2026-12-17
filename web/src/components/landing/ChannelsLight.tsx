"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";

/*
 * Light for the FIG 08 plate (channels.webp, 1942 x 809): comets run left to right along the orange core of each glass
 * tube, and the wet floor brightens under them. The two paths are the cores measured from the image column by column
 * and smoothed (within 2 px of the core), so the light stays inside the glass at every width. The top tube is the
 * first exchange and carries the brighter, quicker light; the bottom one is the second, kept ready.
 *
 * Everything here moves by transform only, so the compositor runs it and a phone repaints nothing per frame:
 * - each tube's light is drawn once, still, along its whole core (the inner layer);
 * - it is seen through a soft comet band, a mask on the outer layer that repeats every 1011 plate pixels;
 * - the outer layer slides one repeat per loop while the inner layer slides back by the same amount, so the light stays
 *   on the tube and only the band travels. The tubes run close to horizontal, so the band reads as a comet on the curve;
 * - the floor glow is a repeating gradient on its own layer that slides with the same timing.
 * Widths in plate pixels: plate W = 1942, repeat P = 1011. The outer layer spans W + P and starts at -P.
 */
const TUBES = [
  { d: "M-64 266C-53 264.6 -21 261.8 0 259.4C21 257 43 253.8 64 251C85 248.3 107 245.1 128 243C149 240.9 171 239.5 192 238.5C213 237.5 235 236.8 256 237C277 237.1 299 238 320 239.3C341 240.6 363 242.6 384 244.9C405 247.2 427 249.9 448 253.1C469 256.4 491 260.2 512 264.5C533 268.9 555 274 576 279.2C597 284.4 619 290 640 295.8C661 301.5 683 308.3 704 313.9C725 319.5 747 324.9 768 329.3C789 333.7 811 337.3 832 340.4C853 343.5 875 346 896 347.8C917 349.7 939 351.2 960 351.3C981 351.3 1003 349.6 1024 348.2C1045 346.8 1067 344.9 1088 342.8C1109 340.7 1131 338.9 1152 335.8C1173 332.7 1195 328.6 1216 324.3C1237 320.1 1259 315.2 1280 310.2C1301 305.2 1323 299.7 1344 294.2C1365 288.7 1387 283 1408 277C1429 271.1 1451 263.9 1472 258.5C1493 253.1 1515 249.3 1536 244.8C1557 240.3 1579 235.4 1600 231.5C1621 227.6 1643 224.2 1664 221.6C1685 219.1 1707 217.3 1728 216.3C1749 215.3 1771 215.3 1792 215.7C1813 216.1 1835 217 1856 218.7C1877 220.5 1899 223.9 1920 226.3C1941 228.6 1973 231.7 1984 232.8", dur: 3.6, delay: 0, gain: 1, floorY: 83.6 },
  { d: "M-64 464C-53 463.1 -21 460.2 0 457.7C21 455.1 43 451.7 64 448.8C85 445.8 107 442.4 128 440C149 437.7 171 435.9 192 434.8C213 433.7 235 433.1 256 433.3C277 433.4 299 434.3 320 435.7C341 437.1 363 439.2 384 441.8C405 444.3 427 447.4 448 451C469 454.6 491 458.9 512 463.5C533 468.1 555 473.4 576 478.8C597 484.2 619 490.1 640 495.8C661 501.6 683 508 704 513.4C725 518.9 747 524.3 768 528.6C789 533 811 536.4 832 539.4C853 542.3 875 544.7 896 546.5C917 548.2 939 549.8 960 549.9C981 549.9 1003 548.2 1024 546.9C1045 545.7 1067 544.2 1088 542.3C1109 540.4 1131 538.5 1152 535.5C1173 532.5 1195 528.5 1216 524.3C1237 520.1 1259 515.1 1280 510.2C1301 505.3 1323 500.3 1344 494.8C1365 489.4 1387 483.1 1408 477.4C1429 471.6 1451 465.4 1472 460.4C1493 455.3 1515 451.3 1536 447C1557 442.7 1579 438.2 1600 434.6C1621 431 1643 427.8 1664 425.4C1685 423.1 1707 421.4 1728 420.6C1749 419.7 1771 419.6 1792 420.2C1813 420.7 1835 421.9 1856 423.8C1877 425.7 1899 429.5 1920 431.5C1941 433.6 1973 435.4 1984 436.1", dur: 5.2, delay: -2.4, gain: 0.72, floorY: 88.5 },
];

// Light along the core, wide and faint to thin and white-hot; strokes in plate pixels.
const LAYERS = [
  { w: 40, c: "#ff5f1f", o: 0.12 },
  { w: 18, c: "#ff6a24", o: 0.34 },
  { w: 7, c: "#ff9a52", o: 0.8 },
  { w: 3.2, c: "#ffd9b5", o: 1 },
  { w: 1.6, c: "#fffaf3", o: 1 },
];

// Outer layer geometry, as shares of the plate width W and of the outer width W + P.
const OUTER: CSSProperties = { left: "-52.060%", width: "152.060%" };
const INNER: CSSProperties = { left: "34.236%", width: "65.764%" };
// The band (one repeat) as a mask tile: soft tail, bright head at 95% of the tile, a short falloff after it. Tiles start
// at plate x -64 + k * P, which is 48.764% of W into the outer layer.
const BAND: CSSProperties = {
  maskImage:
    "linear-gradient(90deg, transparent 40%, rgb(0 0 0 / 0.22) 72%, rgb(0 0 0 / 0.62) 88%, #000 95%, rgb(0 0 0 / 0.35) 97.5%, transparent 100%)",
  maskSize: "34.236% 100%",
  maskRepeat: "repeat-x",
  maskPosition: "48.764% 0",
  WebkitMaskImage:
    "linear-gradient(90deg, transparent 40%, rgb(0 0 0 / 0.22) 72%, rgb(0 0 0 / 0.62) 88%, #000 95%, rgb(0 0 0 / 0.35) 97.5%, transparent 100%)",
  WebkitMaskSize: "34.236% 100%",
  WebkitMaskRepeat: "repeat-x",
  WebkitMaskPosition: "48.764% 0",
};
// Floor glow: one soft pool per tile, centred 120 plate px behind the head (840 of 1011), 260 x 38 plate px.
const pool = (y: number): CSSProperties => ({
  backgroundImage: `radial-gradient(25.7% ${(38 / 809) * 100}% at 83.1% ${y}%, rgb(255 138 61 / 0.5), rgb(255 95 31 / 0.18) 45%, transparent)`,
  backgroundSize: "34.236% 100%",
  backgroundRepeat: "repeat-x",
  backgroundPosition: "48.764% 0",
});
const EDGES = "linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent)";

function Cores({ d, layers }: { d: string; layers: { w: number; c: string; o: number }[] }) {
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1942 809" preserveAspectRatio="xMidYMid slice">
      {layers.map((l) => (
        <path key={l.w} d={d} fill="none" stroke={l.c} strokeOpacity={l.o} strokeWidth={l.w} strokeLinecap="round" />
      ))}
    </svg>
  );
}

export function ChannelsLight() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Runs only while the plate is on screen.
    const io = new IntersectionObserver(([e]) => el.setAttribute("data-on", e.isIntersecting ? "1" : "0"), { rootMargin: "120px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  if (reduce) return null;
  return (
    <div ref={ref} data-on="0" className="flows pointer-events-none absolute inset-0 overflow-hidden mix-blend-screen" aria-hidden="true">
      {/* the cores breathe a little between comets */}
      <div className="flow-breathe absolute inset-0">
        {TUBES.map((t, i) => (
          <Cores key={i} d={t.d} layers={[{ w: 6, c: "#ff7a2e", o: t.gain }]} />
        ))}
      </div>
      {TUBES.map((t, i) => {
        const timing: CSSProperties = { animationDuration: `${t.dur}s`, animationDelay: `${t.delay}s` };
        return (
          <div key={i} style={{ opacity: t.gain }}>
            <div className="flow-run absolute inset-y-0" style={{ ...OUTER, ...BAND, ...timing }}>
              <div className="flow-hold absolute inset-y-0" style={{ ...INNER, ...timing }}>
                <Cores d={t.d} layers={LAYERS} />
              </div>
            </div>
            <div className="absolute inset-0" style={{ maskImage: EDGES, WebkitMaskImage: EDGES }}>
              <div className="flow-run absolute inset-y-0" style={{ ...OUTER, ...pool(t.floorY), ...timing }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
