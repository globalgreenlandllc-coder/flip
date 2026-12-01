"use client";

import { useEffect, useRef, useState } from "react";

/** Less motion asked for, or an automated browser (the walks read a figure as it is, never one on its way). */
function still(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof navigator !== "undefined" && navigator.webdriver) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A figure that counts to its new value when it changes (2026-12-01): the deal line's numbers as the offer moves. The
 * count is a picture only: it starts from what is on the screen and lands exactly on the value, in a third of a second.
 *
 * Never where it could mislead or get in the way: not on the first render (the figure is simply there), not for anyone
 * who asked for less motion, and not in an automated browser. Then the value is shown at once, as before.
 */
export function useCountTo(value: number, ms = 340): number {
  const [shown, setShown] = useState(value);
  // What is on the screen now: a change in the middle of a count starts from there, not from the old target.
  const onScreen = useRef(value);
  const frame = useRef(0);
  useEffect(() => {
    const put = (n: number) => {
      onScreen.current = n;
      setShown(n);
    };
    const start = onScreen.current;
    cancelAnimationFrame(frame.current);
    if (still() || !Number.isFinite(start) || !Number.isFinite(value) || Math.abs(value - start) < 0.5) {
      put(value);
      return;
    }
    const began = performance.now();
    const step = (at: number) => {
      const t = Math.min(1, (at - began) / ms);
      // Ease out: quick at first, settling on the value.
      const eased = 1 - Math.pow(1 - t, 3);
      put(t >= 1 ? value : start + (value - start) * eased);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [value, ms]);
  // Where nothing counts, the figure is the value itself on every render (never the one before, for the render it takes
  // the effect to catch up). The server renders the value too, so the page it sends and the first render agree.
  return still() ? value : shown;
}

/** A counted figure, formatted (dollars on the deal line). */
export function Count({ value, format }: { value: number; format: (n: number) => string }) {
  const n = useCountTo(value);
  return <>{format(n)}</>;
}
