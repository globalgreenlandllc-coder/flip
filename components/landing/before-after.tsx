"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import kitchen from "@/public/brand/concept-kitchen.jpg";
import exterior from "@/public/brand/concept-exterior.jpg";
import { heroFindings, kitchenOptions, SAMPLE_COST_WORDS, type KitchenOption } from "@/lib/engine/sample-house";
import { sampleAtStart } from "./sample-deal";

/**
 * The landing's "See the work. Understand the cost." (2026-12-01, the owner's design concept): a before-and-after with two
 * tabs, Kitchen and Exterior. Each picture is an illustrative AI concept (public/brand/CREDITS.md) whose file holds the
 * "before" on its left half and the "after" on its right half (each half has the box's own shape, so the cover fit,
 * pinned left or right, shows exactly that half). They are made-up pictures, not a real house and not anything RenoFlip
 * drew, and the page says so under them. The kitchen loads when scrolled to; the exterior (the first screen's house)
 * only when its tab is chosen.
 *
 * Beside each, no typed figure: what the planner a result runs on prices that work at on the sample house
 * (lib/engine/sample-house.ts: kitchenOptions, both ways and its pick; heroFindings, the outside's lines), at the
 * planner's placeholder rates, before the reserve.
 *
 * The line between before and after can be dragged on the picture itself (mouse, finger or pen), and moved with the
 * slider under it (which is what a keyboard and a screen reader use). Nothing moves by itself.
 */
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
/** The picture files are twice as wide as their box: the box is about 57% of the page's width from a laptop up, all of it on a phone. */
const SIZES = "(min-width: 1280px) 1400px, (min-width: 1024px) 112vw, calc(200vw - 64px)";

type Room = "kitchen" | "exterior";

export function BeforeAfter({ picturesOn = false, planHref = "#approach" }: { picturesOn?: boolean; planHref?: string }) {
  const [room, setRoom] = useState<Room>("kitchen");
  const [split, setSplit] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  // The sample deal's house as it starts: the same house as the first screen's picture and the sample panel.
  const arv = useMemo(() => sampleAtStart().deal.arv, []);
  const k = useMemo(() => kitchenOptions(arv), [arv]);
  // The outside's lines, once each (the door is counted in the exterior line, as on the first screen's picture).
  const outside = useMemo(() => {
    const seen = new Set<string>();
    return heroFindings(arv).filter((f) => f.cost && !seen.has(f.line) && (seen.add(f.line), true));
  }, [arv]);
  const outsideTotal = outside.reduce((sum, f) => sum + (f.cost?.likely ?? 0), 0);
  const follow = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r && r.width > 0) setSplit(Math.round(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100))));
  };
  const pic = room === "kitchen" ? kitchen : exterior;
  const ratio = room === "kitchen" ? "3 / 2" : "4 / 3";
  const option = (o: KitchenOption, name: string, what: string) => {
    const picked = k.advised === o.option;
    return (
      <li className={`rounded-[12px] border px-4 py-3 ${picked ? "border-[#ff8055] bg-[#1d211b]" : "border-[#2c362d] bg-[#161c17]"}`} data-kitchen-option={o.option} data-advised={picked}>
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-sm font-bold text-[#f3f3ed]">{name}</span>
          {picked && <span className="rounded-[4px] bg-[#ff8055] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#111416]">The plan&apos;s pick</span>}
        </p>
        <p className="tabular mt-1 text-[22px] font-semibold leading-tight tracking-[-0.03em] text-[#f3f3ed]">
          about {money(o.likely)}{" "}
          <span className="text-sm font-normal tracking-normal text-[#aeb7aa]">
            ({money(o.low)} to {money(o.high)})
          </span>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#aeb7aa]">{what}</p>
      </li>
    );
  };
  return (
    <div data-before-after>
      <div className="flex gap-2" role="tablist" aria-label="Which room">
        {(
          [
            ["kitchen", "Kitchen"],
            ["exterior", "Exterior"],
          ] as const
        ).map(([id, name]) => {
          const on = room === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setRoom(id);
                setSplit(50);
              }}
              className={`min-h-10 rounded-full border px-5 text-sm font-semibold motion-safe:transition-colors ${on ? "border-[#ff8055] bg-[#2a1f19] text-white" : "border-[#3a443b] text-[#c9cec6] hover:border-[#aeb7aa]"}`}
              data-room-tab={id}
            >
              {name}
            </button>
          );
        })}
      </div>
      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1.45fr_1fr] lg:gap-12">
        <div className="min-w-0">
          <div
            ref={box}
            className="relative w-full max-w-full cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-[14px] bg-[#1a201b]"
            style={{ aspectRatio: ratio }}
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
            data-concept-picture={room}
          >
            {/* It stands far down the page: it loads when it is scrolled to (the exterior only once its tab is chosen). */}
            <Image key={`${room}-before`} src={pic} alt={`Illustrative concept: ${room} before`} fill draggable={false} loading="lazy" placeholder="blur" sizes={SIZES} className="object-cover object-left" />
            <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
              <Image key={`${room}-after`} src={pic} alt={`Illustrative concept: ${room} after`} fill draggable={false} loading="lazy" placeholder="blur" sizes={SIZES} className="object-cover object-right" />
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
          <label className="mt-4 flex items-center gap-4 text-sm text-[#c9cec6]">
            <span className="shrink-0">Compare the possibilities</span>
            <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="range min-w-0 flex-1" aria-label="Compare before and after" aria-valuetext={`${100 - split}% of the picture shows the after concept`} />
          </label>
          <p className="mt-3 text-xs leading-relaxed text-[#8f988f]" data-concept-note>
            Illustrative concept pictures, AI-generated for this page: not photos of a real house or of a finished project, and not made by RenoFlip.{" "}
            {picturesOn
              ? "In Deal Studio, RenoFlip draws the same kind of AI concept from a photo of a room, the listing's own or yours, at the level your plan chose, labelled “AI concept”."
              : "RenoFlip does not draw renovations yet; a before-and-after of your own photos is coming."}
          </p>
        </div>

        {room === "kitchen" ? (
          <div className="flex min-w-0 flex-col justify-center" data-kitchen-plan>
            <p className="text-sm font-semibold text-[#ff9b6e]">A dated kitchen, priced two ways</p>
            <h3 className="mt-3 text-balance text-[30px] font-semibold leading-tight tracking-[-0.045em] text-[#f3f3ed]">Keep the layout. Improve the finish.</h3>
            <p className="mt-3 leading-relaxed text-[#c9cec6]">Compare a kitchen refresh with a full replace in the same layout. On the sample house the plan prices that kitchen both ways, and keeps the one that earns its place.</p>
            <ul className="mt-5 space-y-2.5">
              {option(k.refresh, "Refresh", "Painted cabinets, new pulls, a new faucet and light; the counters and the appliances stay.")}
              {option(k.replace, "Full replace, same layout", "New cabinets, quartz counters, a backsplash, a sink, and new versions of the appliances there.")}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-[#8f988f]" data-kitchen-note>
              Sample data, worked out by RenoFlip&apos;s own engine for the sample house at {SAMPLE_COST_WORDS}, before the reserve for what photos cannot show. On a result, the plan is priced from your listing&apos;s own photos.
            </p>
            <a href={planHref} className="mt-6 flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-[#3a443b] bg-[#1a201b] px-4 text-sm font-semibold text-[#f3f3ed] hover:border-[#aeb7aa]">
              Explore the renovation plan <span aria-hidden>↗</span>
            </a>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col justify-center" data-exterior-plan>
            <p className="text-sm font-semibold text-[#ff9b6e]">The outside, priced line by line</p>
            <h3 className="mt-3 text-balance text-[30px] font-semibold leading-tight tracking-[-0.045em] text-[#f3f3ed]">Fix what buyers see first.</h3>
            <p className="mt-3 leading-relaxed text-[#c9cec6]">The roof, the siding and paint, the windows and the yard: on the sample house each is a line of the plan, with its own price.</p>
            <ul className="mt-5 divide-y divide-[#2c362d] border-y border-[#2c362d]">
              {outside.map((f) => (
                <li key={f.line} className="flex items-baseline justify-between gap-3 py-2.5 text-sm" data-exterior-line={f.line}>
                  <span className="min-w-0 text-[#e5e7e0]">
                    {f.lineLabel}
                    <span className="block text-xs text-[#8f988f]">{f.does}</span>
                  </span>
                  <span className="tabular shrink-0 font-semibold text-[#f3f3ed]">about {money(f.cost?.likely ?? 0)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-baseline justify-between gap-3 text-sm">
              <span className="text-[#aeb7aa]">The outside, in all</span>
              <span className="tabular text-[22px] font-semibold tracking-[-0.03em] text-[#f3f3ed]" data-exterior-total>
                about {money(outsideTotal)}
              </span>
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#8f988f]" data-exterior-note>
              Sample data, worked out by RenoFlip&apos;s own engine for the sample house at {SAMPLE_COST_WORDS}, before the reserve for what photos cannot show. Not a quote for the picture.
            </p>
            <a href={planHref} className="mt-6 flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-[#3a443b] bg-[#1a201b] px-4 text-sm font-semibold text-[#f3f3ed] hover:border-[#aeb7aa]">
              Explore the renovation plan <span aria-hidden>↗</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
