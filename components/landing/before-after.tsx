"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import kitchen from "@/public/brand/concept-kitchen.jpg";
import { kitchenOptions, SAMPLE_COST_WORDS, type KitchenOption } from "@/lib/engine/sample-house";
import { sampleAtStart } from "./sample-deal";

/**
 * The landing page's kitchen before-and-after (2026-11-30: the exterior is the first screen's picture,
 * components/landing/hero-house.tsx, and is not shown twice). Its picture is the design's illustrative kitchen concept
 * (public/brand/CREDITS.md): the file holds the "before" on its left half and the "after" on its right half (each half
 * has the box's own shape, so the cover fit, pinned left or right, shows exactly that half). It is a made-up AI
 * picture, not a real house and not anything RenoFlip drew, and the page says so under it. It loads when scrolled to.
 *
 * Beside it, no typed figure: what the planner a result runs on prices that kitchen at on the sample house, both ways,
 * and which of the two it advises (lib/engine/sample-house.ts kitchenOptions), at the planner's placeholder rates.
 *
 * The line between before and after can be dragged on the picture itself (mouse, finger or pen), and moved with the
 * slider under it (which is what a keyboard and a screen reader use). Nothing moves by itself.
 */
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
/** The picture file is twice as wide as its box: the box is about 57% of the page's width from a laptop up, all of it on a phone. */
const SIZES = "(min-width: 1280px) 1400px, (min-width: 1024px) 112vw, calc(200vw - 64px)";

export function BeforeAfter({ picturesOn = false }: { picturesOn?: boolean }) {
  const [split, setSplit] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  // The sample deal's house as it starts: the same house as the first screen's picture and the sample panel.
  const k = useMemo(() => kitchenOptions(sampleAtStart().deal.arv), []);
  /** Where the pointer is across the picture, as the share of it showing "before". */
  const follow = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r && r.width > 0) setSplit(Math.round(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100))));
  };
  const option = (o: KitchenOption, name: string, what: string) => {
    const picked = k.advised === o.option;
    return (
      <li className={`rounded-[12px] border bg-white px-4 py-3 ${picked ? "border-[#141820]" : "border-[#dfe3e8]"}`} data-kitchen-option={o.option} data-advised={picked}>
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-sm font-bold text-[#141820]">{name}</span>
          {picked && <span className="rounded-[4px] bg-[#141820] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-white">The plan&apos;s pick</span>}
        </p>
        <p className="tabular mt-1 text-[22px] font-semibold leading-tight tracking-[-0.03em] text-[#141820]">
          about {money(o.likely)}{" "}
          <span className="text-sm font-normal tracking-normal text-[#596170]">
            ({money(o.low)} to {money(o.high)})
          </span>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#596170]">{what}</p>
      </li>
    );
  };
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.45fr_1fr] lg:gap-12" data-before-after>
      <div className="min-w-0">
        <div
          ref={box}
          className="relative w-full max-w-full cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-[12px] bg-[#e9ecf0]"
          style={{ aspectRatio: "3 / 2" }}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            follow(e.clientX);
          }}
          onPointerMove={(e) => {
            if (dragging.current) follow(e.clientX);
          }}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          data-concept-picture
        >
          {/* It stands far down the page: it loads when it is scrolled to. */}
          <Image src={kitchen} alt="Illustrative concept: kitchen before" fill draggable={false} loading="lazy" placeholder="blur" sizes={SIZES} className="object-cover object-left" />
          <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
            <Image src={kitchen} alt="Illustrative concept: kitchen after" fill draggable={false} loading="lazy" placeholder="blur" sizes={SIZES} className="object-cover object-right" />
          </div>
          <span className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${split}%` }} aria-hidden />
          <span className="pointer-events-none absolute top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-[#141820]/85 text-white shadow-[0_6px_18px_rgb(0_0_0_/_0.35)]" style={{ left: `${split}%` }} aria-hidden>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 7-5 5 5 5M15 7l5 5-5 5" />
            </svg>
          </span>
          <span className="pointer-events-none absolute left-3 top-3 rounded-[3px] bg-black/60 px-2 py-1 text-[11px] font-semibold text-white" data-concept-label>
            Before · concept
          </span>
          <span className="pointer-events-none absolute right-3 top-3 rounded-[3px] bg-black/60 px-2 py-1 text-[11px] font-semibold text-white">After · concept</span>
        </div>
        <label className="mt-4 flex items-center gap-4 text-sm text-[#596170]">
          <span className="shrink-0">Drag the picture, or this slider</span>
          <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="range min-w-0 flex-1" aria-label="Compare before and after" aria-valuetext={`${100 - split}% of the picture shows the after concept`} />
        </label>
        <p className="mt-3 text-xs leading-relaxed text-[#626a77]" data-concept-note>
          Illustrative concept pictures, AI-generated for this page: not photos of a real house or of a finished project, and not made by RenoFlip.{" "}
          {picturesOn
            ? "In Deal Studio, RenoFlip draws the same kind of AI concept from a photo of a room, the listing's own or yours, at the level your plan chose, labelled “AI concept”."
            : "RenoFlip does not draw renovations yet; a before-and-after of your own photos is coming."}
        </p>
      </div>
      <div className="flex min-w-0 flex-col justify-center" data-kitchen-plan>
        <p className="text-sm font-semibold text-[#b9411d]">A dated kitchen, priced two ways</p>
        <h3 className="mt-3 text-[30px] font-semibold leading-tight tracking-[-0.045em] text-[#141820]">Keep the layout. Pick the level.</h3>
        <p className="mt-3 leading-relaxed text-[#596170]">The picture shows a full replacement in the same layout: new cabinets, counters and appliances. On the sample house the plan prices that kitchen both ways, and picks the one that leaves more.</p>
        <ul className="mt-5 space-y-2.5">
          {option(k.refresh, "Refresh", "Painted cabinets, new pulls, a new faucet and light; the counters and the appliances stay.")}
          {option(k.replace, "Full replace, same layout", "New cabinets, quartz counters, a backsplash, a sink, and new versions of the appliances there.")}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-[#626a77]" data-kitchen-note>
          Sample data, worked out by RenoFlip&apos;s own engine for the sample house at {SAMPLE_COST_WORDS}, before the reserve for what photos cannot show. On a result, the plan is priced from your listing&apos;s own photos.
        </p>
        <a href="#approach" className="btn-secondary mt-6 self-start">
          Compare sample strategies
        </a>
      </div>
    </div>
  );
}
