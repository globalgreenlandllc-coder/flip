"use client";

import { useEffect } from "react";

/**
 * The landing's sections rise into view as the page is scrolled (2026-12-01). Only a section still below the first
 * screen waits, and only with JavaScript running, motion allowed and a person at the wheel: without JavaScript, under
 * prefers-reduced-motion, and for an automated browser (navigator.webdriver) every section is simply there. What a
 * section says is never changed, only when it fades in (app/globals.css [data-reveal]).
 */
export function Reveal() {
  useEffect(() => {
    if (navigator.webdriver) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof IntersectionObserver === "undefined") return;
    const els = [...document.querySelectorAll<HTMLElement>("[data-reveal]")].filter((el) => el.getBoundingClientRect().top > window.innerHeight * 0.92);
    if (els.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.reveal = "in";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    for (const el of els) {
      el.dataset.reveal = "wait";
      io.observe(el);
    }
    // Whatever happens, nothing stays hidden: after a while everything is shown.
    const safety = window.setTimeout(() => els.forEach((el) => (el.dataset.reveal = "in")), 12_000);
    return () => {
      io.disconnect();
      window.clearTimeout(safety);
    };
  }, []);
  return null;
}
