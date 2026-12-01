"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import house from "@/public/brand/hero-house.webp";
import { toneOf } from "@/lib/engine/deal-line";
import { TONE } from "@/components/ui/tone";
import { useSampleNow } from "./sample-deal";
import { Roll } from "./roll";

/*
 * The first screen's picture, as the owner's design concept has it (2026-12-01, "adapt this design to current"): one
 * card with the design's own two-storey house (public/brand/hero-house.webp, an AI-generated illustration: its "before"
 * on the left half of the file, its "after" on the right), "Drag to compare" under it, and three figures: the sample
 * deal's renovation, resale and profit.
 *
 * The figures are not the pictured house's. They are the landing's sample deal, worked out by the engine a result runs
 * on (sample-deal.tsx), and the one line under them says so; the picture says it is an AI concept on its face.
 *
 * "Before" is on the left and "after" comes in from the right. The line between them is dragged on the picture (mouse,
 * finger or pen) or moved with the slider under it (arrow keys, and what a screen reader uses). Nothing moves by itself.
 * Before 2026-12-01 (evening) a made-up rambler with five spots to open stood here.
 */

/** Where the line rests, in per cent from the left: half before, half after, so the work shows from the first second. */
const REST = 50;
/** The file holds both halves side by side, so each layer is twice the box's width. */
const SIZES = "(min-width: 1360px) 1400px, (min-width: 1024px) 100vw, 200vw";

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;

const tag = "pointer-events-none absolute z-10 rounded-[6px] bg-[#172018]/90 px-2.5 py-1 text-[11px] font-semibold text-[#f3f3ed]";

export function HeroHouse() {
  const [line, setLine] = useState(REST);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const now = useSampleNow();
  const tint = TONE[toneOf(now.standing)].tint;

  function moveTo(clientX: number) {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    setLine(Math.round(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100))));
  }

  return (
    <figure className="min-w-0 overflow-hidden rounded-[18px] border border-[#2c362d] bg-[#151b16]" data-hero-house>
      <div
        ref={box}
        className="relative aspect-[4/3] touch-pan-y select-none overflow-hidden bg-[#1a201b] sm:aspect-[7/5]"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && moveTo(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        data-hero-picture
      >
        {/* After: the file's right half fills the box. */}
        <div className="absolute inset-y-0 left-[-100%] w-[200%]" aria-hidden>
          <Image src={house} alt="" fill priority placeholder="blur" sizes={SIZES} className="object-cover" draggable={false} />
        </div>
        {/* Before: the file's left half, cut at the line. */}
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - line}% 0 0)` }} aria-hidden>
          <div className="absolute inset-y-0 left-0 w-[200%]">
            <Image src={house} alt="" fill priority placeholder="blur" sizes={SIZES} className="object-cover" draggable={false} />
          </div>
        </div>
        <span className="sr-only">An AI-generated illustration of a two-storey house, before and after a renovation: not a real house.</span>
        <span className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${line}%` }} aria-hidden />
        <span className="pointer-events-none absolute top-1/2 z-10 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#141820] shadow-[0_6px_18px_rgb(0_0_0_/_0.35)]" style={{ left: `${line}%` }} aria-hidden>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 7-5 5 5 5M15 7l5 5-5 5" />
          </svg>
        </span>
        <span className={`${tag} left-3 top-3 rounded-[4px] text-[10px] uppercase tracking-[0.1em] sm:left-4 sm:top-4`}>The possibilities, in picture</span>
        <span className={`${tag} right-3 top-3 rounded-full text-[10px] uppercase tracking-[0.1em] sm:right-4 sm:top-4`} data-hero-picture-label>
          AI concept
        </span>
        <span className={`${tag} bottom-3 left-3 sm:bottom-4 sm:left-4`} data-hero-side="before">
          Before
        </span>
        <span className={`${tag} bottom-3 right-3 sm:bottom-4 sm:right-4`} data-hero-side="after">
          After concept
        </span>
      </div>

      {/* The slider a keyboard and a screen reader use; it stands where the line stands. */}
      <div className="flex items-center gap-3 border-b border-[#2c342d] px-4 py-2.5 text-[12px] text-[#c9cec6] sm:px-5">
        <span className="shrink-0">Drag to compare</span>
        <input type="range" min={0} max={100} value={line} onChange={(e) => setLine(Number(e.target.value))} className="range min-w-[80px] flex-1" aria-label="Move the line between before and after" aria-valuetext={`${100 - line}% of the picture shows the house after the work`} data-hero-slider />
        <span className="flex shrink-0 gap-1" role="group" aria-label="Show the whole house">
          <button type="button" onClick={() => setLine(100)} className="min-h-9 rounded-[7px] px-1.5 font-semibold text-[#e5e7e0] underline-offset-4 hover:underline">
            Before
          </button>
          <button type="button" onClick={() => setLine(0)} className="min-h-9 rounded-[7px] px-1.5 font-semibold text-[#e5e7e0] underline-offset-4 hover:underline">
            After
          </button>
        </span>
      </div>

      {/* The sample deal's own three figures (not the pictured house's). */}
      <dl className="grid grid-cols-3 gap-x-3 px-4 pt-4 sm:gap-x-5 sm:px-5" data-hero-line>
        <div className="min-w-0">
          <dt className="text-[11px] text-[#aeb7aa] sm:text-xs">Sample renovation</dt>
          <dd className="tabular mt-1 text-[19px] font-semibold leading-tight tracking-[-0.035em] text-[#f3f3ed] min-[400px]:text-[22px] sm:text-[28px]" data-hero-putin>
            <Roll value={money(now.deal.rehabWithReserve)} />
          </dd>
          <dd className="mt-1 text-[11px] leading-snug text-[#9aa39a]">Including reserve</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-[#aeb7aa] sm:text-xs">Sample resale</dt>
          <dd className="tabular mt-1 text-[19px] font-semibold leading-tight tracking-[-0.035em] text-[#f3f3ed] min-[400px]:text-[22px] sm:text-[28px]" data-hero-resale>
            <Roll value={money(now.deal.arv)} />
          </dd>
          <dd className="mt-1 text-[11px] leading-snug text-[#9aa39a]">Assumed, not appraised</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-[#aeb7aa] sm:text-xs">Sample profit</dt>
          <dd className={`tabular mt-1 text-[19px] font-semibold leading-tight tracking-[-0.035em] min-[400px]:text-[22px] sm:text-[28px] ${tint}`} data-hero-profit>
            <Roll value={signed(now.deal.profit)} />
          </dd>
          <dd className="mt-1 text-[11px] leading-snug text-[#9aa39a]">After costs · before tax</dd>
        </div>
      </dl>
      <figcaption className="px-4 pb-4 pt-3 text-[11px] leading-relaxed text-[#9aa39a] sm:px-5" data-hero-picture-note>
        AI illustration. Numbers are from a separate sample scenario, not a valuation of the pictured house.
      </figcaption>
    </figure>
  );
}
