"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A figure whose digits rise into place the first time it comes into view (2026-12-01, the redesign's "numbers that
 * count up"). The text is the figure itself from the first render: every character is in the page as it will stay, so a
 * screen reader, a copy, a search engine and a walk all read the final figure; only how it appears moves. A character
 * that changes later (the sample's price slider) rises again, the others stay put. Still under
 * prefers-reduced-motion (app/globals.css .rf-roll).
 */
export function Roll({ value, className = "" }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [play, setPlay] = useState(false);
  useEffect(() => {
    const el = ref.current;
    // Without an observer there is nothing to wait for, and nothing moves: the figure is simply there.
    if (!el || play || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPlay(true);
          io.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [play]);
  return (
    <span ref={ref} className={`rf-roll ${className}`} data-play={play ? "" : undefined}>
      {[...value].map((ch, i) => (
        // Keyed by place and character: a character that changes is a new one, and rises; the rest stay.
        <span key={`${i}-${ch}`} style={{ "--i": i } as React.CSSProperties}>
          {ch}
        </span>
      ))}
    </span>
  );
}
