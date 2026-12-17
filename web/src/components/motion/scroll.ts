"use client";
import { useEffect, useSyncExternalStore, type RefObject } from "react";
import { motionValue, useMotionValue, useTransform, type MotionValue } from "framer-motion";

/*
 * One scroll listener and one layout observer for the whole page.
 *
 * framer-motion's useScroll({ target }) walks every target's offsetParent chain on every scroll frame. With about forty
 * parallax targets on the landing that was some 300 forced layout reads per frame, which on a phone ate the frame
 * budget. Here every element is measured once, then again only when the layout changes (resize, fonts, images), and
 * progress on scroll is plain arithmetic on the shared scroll position.
 */

/** window.scrollY, updated once per scroll event. */
export const pageY = motionValue(0);
/** Height of the layout viewport (stable while a phone's address bar slides). */
export const viewH = motionValue(800);

const measurers = new Set<() => void>();
let started = false;
let queued = false;

function flush() {
  queued = false;
  viewH.set(document.documentElement.clientHeight);
  pageY.set(window.scrollY);
  measurers.forEach((m) => m());
}

function requestMeasure() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(flush);
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  viewH.set(document.documentElement.clientHeight);
  pageY.set(window.scrollY);
  window.addEventListener("scroll", () => pageY.set(window.scrollY), { passive: true });
  window.addEventListener("resize", requestMeasure);
  new ResizeObserver(requestMeasure).observe(document.body);
  document.fonts?.ready.then(requestMeasure);
}

/** Top of an element in the document, from layout offsets, so transforms on it or its parents do not feed back. */
function docTop(el: HTMLElement) {
  let y = 0;
  let n: HTMLElement | null = el;
  while (n) {
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return y;
}

/**
 * How far the page has scrolled through an element, 0 to 1.
 * - "pass": from its top entering at the bottom of the screen to its bottom leaving at the top.
 * - "enter": from its top entering at the bottom to its top reaching `line` (fraction of the screen from the top).
 * - "leave": from its top at the top of the screen to its bottom at the top.
 * - "pin": from its top at the top of the screen to its bottom at the bottom (a sticky stage inside it).
 */
export function useTrackedProgress(ref: RefObject<HTMLElement | null>, kind: "pass" | "enter" | "leave" | "pin", line = 0.5): MotionValue<number> {
  const from = useMotionValue(0);
  const to = useMotionValue(1);
  useEffect(() => {
    start();
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = docTop(el);
      const h = el.offsetHeight;
      const vh = viewH.get();
      const [s, e] =
        kind === "pass" ? [top - vh, top + h] : kind === "enter" ? [top - vh, top - line * vh] : kind === "leave" ? [top, top + h] : [top, top + h - vh];
      from.set(s);
      to.set(e);
    };
    measure();
    measurers.add(measure);
    return () => {
      measurers.delete(measure);
    };
  }, [ref, kind, line, from, to]);
  return useTransform([pageY, from, to], ([y, s, e]: number[]) => (e === s ? 0 : Math.min(1, Math.max(0, (y - s) / (e - s)))));
}

/** A media query as state; false on the server and on the first render. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
