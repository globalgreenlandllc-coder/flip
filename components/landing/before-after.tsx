"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import house from "@/public/brand/hero-house.webp";
import kitchen from "@/public/brand/concept-kitchen.jpg";
import exterior from "@/public/brand/concept-exterior.jpg";
import { heroFindings, kitchenOptions } from "@/lib/engine/sample-house";
import { toneOf } from "@/lib/engine/deal-line";
import { TONE } from "@/components/ui/tone";
import { sampleAtStart, useSampleNow } from "./sample-deal";
import { Roll } from "./roll";

/**
 * The landing's "See the work. Understand the cost." (2026-12-01, the owner's design concept): a before-and-after with
 * three tabs, Whole house, Kitchen and Exterior. Each picture is an illustrative AI concept (public/brand/CREDITS.md)
 * whose file holds the "before" on its left half and the "after" on its right half (each half has the box's own shape,
 * so the cover fit, pinned left or right, shows exactly that half). They are made-up pictures, not a real house and not
 * anything RenoFlip drew, and the page says so under them. The whole house loads when scrolled to; the kitchen and the
 * exterior only when their tabs are chosen.
 *
 * The whole house is the design's own two-storey house. It stood on the first screen until 2026-12-01 (night), when the
 * owner asked for it lower on the page ("lets use it somewhere on the bottom"), with what stood with it: "AI concept"
 * on its face, Before and After concept, "Drag to compare" with its Before and After buttons, the sample deal's three
 * figures (renovation, resale and profit: the sample panel's own, sample-deal.tsx, not the pictured house's) and the
 * one line that says so.
 *
 * Beside the kitchen and the exterior, no typed figure: what the planner a result runs on prices that work at on the
 * sample house (lib/engine/sample-house.ts: kitchenOptions, both ways and its pick; heroFindings, the outside's lines),
 * at the planner's placeholder rates, before the reserve.
 *
 * The line between before and after can be dragged on the picture itself (mouse, finger or pen), and moved with the
 * slider under it (which is what a keyboard and a screen reader use). Nothing moves by itself.
 */
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
/** The picture files are twice as wide as their box: the box is about 57% of the page's width from a laptop up, all of it on a phone. */
const SIZES = "(min-width: 1280px) 1400px, (min-width: 1024px) 112vw, calc(200vw - 64px)";

type Room = "house" | "kitchen" | "exterior";
/** Each tab's picture and its box's shape (half of the file). */
const PICTURES = { house: { src: house, ratio: "4 / 3", says: "house" }, kitchen: { src: kitchen, ratio: "3 / 2", says: "kitchen" }, exterior: { src: exterior, ratio: "4 / 3", says: "exterior" } } as const;
/** A label on a picture. Its size is said where it is used: `small` (capitals) or `plain`. */
const label = "pointer-events-none absolute rounded-[3px] bg-black/60 px-2 py-1 font-semibold text-white";
const small = "text-[10px] uppercase tracking-[0.1em]";
const plain = "text-[11px]";
const figure = "tabular mt-1 text-[19px] font-semibold leading-tight tracking-[-0.035em] min-[400px]:text-[22px] sm:text-[26px]";
/** The planner's two ways for the sample kitchen, as the one figure names its pick. */
const kitchenWords = { refresh: "a refresh", replace: "a full replace, same layout" } as const;

export function BeforeAfter({ planHref }: { picturesOn?: boolean; planHref: string }) {
  const [room, setRoom] = useState<Room>("house");
  const [split, setSplit] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  // The sample deal's house as it starts: the same house as the sample panel.
  const arv = useMemo(() => sampleAtStart().deal.arv, []);
  const k = useMemo(() => kitchenOptions(arv), [arv]);
  // The outside's lines, once each (the door is counted in the exterior line).
  const outside = useMemo(() => {
    const seen = new Set<string>();
    return heroFindings(arv).filter((f) => f.cost && !seen.has(f.line) && (seen.add(f.line), true));
  }, [arv]);
  const outsideTotal = outside.reduce((sum, f) => sum + (f.cost?.likely ?? 0), 0);
  // The whole house's three figures: the sample deal as it stands now (the sample panel's own), not the pictured house's.
  const now = useSampleNow();
  const tint = TONE[toneOf(now.standing)].tint;
  const follow = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r && r.width > 0) setSplit(Math.round(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100))));
  };
  const { src: pic, ratio, says } = PICTURES[room];
  return (
    <div data-before-after>
      <div className="flex gap-1.5 max-[339px]:flex-wrap min-[380px]:gap-2" role="tablist" aria-label="Which room" data-room-tabs>
        {(
          [
            ["house", "Whole house"],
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
              className={`min-h-10 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold motion-safe:transition-colors min-[380px]:px-5 ${on ? "border-[#ff8055] bg-[#2a1f19] text-white" : "border-[#3a443b] text-[#c9cec6] hover:border-[#aeb7aa]"}`}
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
            <Image key={`${room}-before`} src={pic} alt={`Illustrative concept: ${says} before`} fill draggable={false} loading="lazy" placeholder="blur" sizes={SIZES} className="object-cover object-left" />
            <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
              <Image key={`${room}-after`} src={pic} alt={`Illustrative concept: ${says} after`} fill draggable={false} loading="lazy" placeholder="blur" sizes={SIZES} className="object-cover object-right" />
            </div>
            <span className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${split}%` }} aria-hidden />
            <span className="pointer-events-none absolute top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-[#141820]/85 text-white shadow-[0_6px_18px_rgb(0_0_0_/_0.35)]" style={{ left: `${split}%` }} aria-hidden>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 7-5 5 5 5M15 7l5 5-5 5" />
              </svg>
            </span>
            {room === "house" ? (
              <>
                {/* Under 380 px the two top labels would meet: the left one gives way; "AI concept" always stands. */}
                <span className={`${label} ${small} left-3 top-3 max-[379px]:hidden`} data-house-title>
                  The possibilities, in picture
                </span>
                <span className={`${label} ${small} right-3 top-3`} data-concept-label>
                  AI concept
                </span>
                <span className={`${label} ${plain} bottom-3 left-3`} data-house-side="before">
                  Before
                </span>
                <span className={`${label} ${plain} bottom-3 right-3`} data-house-side="after">
                  After concept
                </span>
              </>
            ) : (
              <>
                <span className={`${label} ${plain} left-3 top-3`} data-concept-label>
                  Before · concept
                </span>
                <span className={`${label} ${plain} right-3 top-3`}>Proposed finish</span>
              </>
            )}
          </div>
          {/* The slider a keyboard and a screen reader use; it stands where the line stands. */}
          <div className="mt-4 flex items-center gap-4 text-sm text-[#c9cec6]">
            <span className="shrink-0">{room === "house" ? "Drag to compare" : "Compare the possibilities"}</span>
            <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="range min-w-0 flex-1" aria-label="Compare before and after" aria-valuetext={`${100 - split}% of the picture shows the after concept`} data-concept-slider />
            {room === "house" && (
              <span className="flex shrink-0 gap-1" role="group" aria-label="Show the whole house">
                <button type="button" onClick={() => setSplit(100)} className="min-h-9 rounded-[7px] px-1.5 text-[12px] font-semibold text-[#e5e7e0] underline-offset-4 hover:underline">
                  Before
                </button>
                <button type="button" onClick={() => setSplit(0)} className="min-h-9 rounded-[7px] px-1.5 text-[12px] font-semibold text-[#e5e7e0] underline-offset-4 hover:underline">
                  After
                </button>
              </span>
            )}
          </div>
          {/* One line, the design's, with "AI" said: what these pictures are, and are not. */}
          <p className="mt-3 text-[11px] leading-relaxed text-[#9aa39a]" data-concept-note>
            Illustrative AI concepts, not completed projects. Images do not establish hidden conditions.
          </p>
        </div>

        {room === "house" ? (
          <div className="flex min-w-0 flex-col justify-center" data-house-plan>
            <p className="text-[12px] font-semibold text-[#ff9b6e]">The whole house</p>
            <h3 className="mt-3 text-balance text-[30px] font-medium leading-[1.12] tracking-[-0.045em] text-[#f3f3ed] sm:text-[39px]">One house. Before and after.</h3>
            <p className="mt-4 text-[15px] leading-relaxed text-[#c9cec6]">Drag the line across the picture, then open the rooms. The three figures are the sample deal&apos;s.</p>
            {/* The sample deal's own three figures (not the pictured house's). */}
            <dl className="mt-8 grid grid-cols-3 gap-x-3 sm:gap-x-5" data-house-line>
              <div className="min-w-0">
                <dt className="text-[11px] text-[#aeb7aa] sm:text-xs">Sample renovation</dt>
                <dd className={`${figure} text-[#f3f3ed]`} data-house-putin>
                  <Roll value={money(now.deal.rehabWithReserve)} />
                </dd>
                <dd className="mt-1 text-[11px] leading-snug text-[#9aa39a]">Including reserve</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-[#aeb7aa] sm:text-xs">Sample resale</dt>
                <dd className={`${figure} text-[#f3f3ed]`} data-house-resale>
                  <Roll value={money(now.deal.arv)} />
                </dd>
                <dd className="mt-1 text-[11px] leading-snug text-[#9aa39a]">Assumed, not appraised</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] text-[#aeb7aa] sm:text-xs">Sample profit</dt>
                <dd className={`${figure} ${tint}`} data-house-profit>
                  <Roll value={signed(now.deal.profit)} />
                </dd>
                <dd className="mt-1 text-[11px] leading-snug text-[#9aa39a]">After costs · before tax</dd>
              </div>
            </dl>
            <p className="mt-4 text-[11px] leading-relaxed text-[#9aa39a]" data-house-note>
              AI illustration. Numbers are from a separate sample scenario, not a valuation of the pictured house.
            </p>
            <a href={planHref} className="mt-6 flex min-h-[47px] items-center justify-between gap-3 rounded-[8px] bg-[#242b24] px-4 text-[13px] font-semibold text-[#f3f3ed] hover:bg-[#2d362d]">
              Explore the renovation plan <span aria-hidden>↗</span>
            </a>
          </div>
        ) : room === "kitchen" ? (
          <div className="flex min-w-0 flex-col justify-center" data-kitchen-plan>
            <p className="text-[12px] font-semibold text-[#ff9b6e]">A more considered renovation</p>
            <h3 className="mt-3 text-balance text-[30px] font-medium leading-[1.12] tracking-[-0.045em] text-[#f3f3ed] sm:text-[39px]">Keep the layout. Improve the finish.</h3>
            <p className="mt-4 text-[15px] leading-relaxed text-[#c9cec6]">Compare a kitchen refresh with your own costs. Keep the work that earns its place in the plan.</p>
            {/* One figure: the planner's own pick for the sample house's kitchen (lib/engine/sample-house.ts), its likely
                cost at the planner's placeholder rates, before the reserve. */}
            <p className="mt-8 text-[12px] text-[#aeb7aa]">Sample scope · {kitchenWords[k.advised]}</p>
            <p className="tabular mt-1 text-[35px] font-medium leading-tight tracking-[-0.04em] text-[#f3f3ed]" data-kitchen-option={k.advised} data-advised="true">
              {money(k[k.advised].likely)}
            </p>
            <p className="mt-1 text-[11px] text-[#9aa39a]" data-kitchen-note>
              Before reserve · not a quote for the image
            </p>
            <p className="mt-6 text-[13px] leading-relaxed text-[#aeb7aa]">Less expensive work can improve the margin. A different scope needs a fresh look at the resale assumption.</p>
            <a href={planHref} className="mt-5 flex min-h-[47px] items-center justify-between gap-3 rounded-[8px] bg-[#242b24] px-4 text-[13px] font-semibold text-[#f3f3ed] hover:bg-[#2d362d]">
              Explore the renovation plan <span aria-hidden>↗</span>
            </a>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col justify-center" data-exterior-plan>
            <p className="text-[12px] font-semibold text-[#ff9b6e]">The outside, priced line by line</p>
            <h3 className="mt-3 text-balance text-[30px] font-medium leading-[1.12] tracking-[-0.045em] text-[#f3f3ed] sm:text-[39px]">Fix what buyers see first.</h3>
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
            <p className="mt-2 text-[11px] leading-relaxed text-[#9aa39a]" data-exterior-note>
              Sample data from RenoFlip&apos;s own engine for the sample house · before reserve · not a quote for the image
            </p>
            <a href={planHref} className="mt-5 flex min-h-[47px] items-center justify-between gap-3 rounded-[8px] bg-[#242b24] px-4 text-[13px] font-semibold text-[#f3f3ed] hover:bg-[#2d362d]">
              Explore the renovation plan <span aria-hidden>↗</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
