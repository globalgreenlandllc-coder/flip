"use client";

import { useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import exterior from "@/public/brand/concept-exterior.jpg";
import { toneOf, toneWords } from "@/lib/engine/deal-line";
import { heroFindings, type HeroFinding } from "@/lib/engine/sample-house";
import { Icon } from "@/components/ui/icon";
import { TONE, ToneChip } from "@/components/ui/tone";
import { HERO_PICTURE_SIZES } from "./hero-band";
import { sampleAtStart, useSampleNow } from "./sample-deal";

/*
 * The first screen's picture: "what RenoFlip sees". A made-up rambler (public/brand/concept-exterior.jpg: an
 * AI-generated illustration, its "before" on the left half and its "after" on the right, each the box's own shape),
 * with five spots on it. A spot opens a small card: what the photos show there, the work a plan does, and its cost.
 *
 * Nothing on it is typed as a result. The reading at each spot is the sample's input; the work, its reason and its
 * cost are a plan's own lines from the planner a result runs on (lib/engine/sample-house.ts), for the sample deal's
 * house; the line under the picture is the sample deal's own, as it stands now (useSampleNow: the panel below moves
 * it). The set is marked SAMPLE DATA once, and the picture says it is an AI-generated illustration, not a real house.
 *
 * The "after" comes in from the left: the line between the two is dragged by its handle (mouse, finger or pen) or moved with the slider under
 * the picture (arrow keys, and what a screen reader uses). Nothing moves by itself; the spots' rings open out twice on
 * load and are still under prefers-reduced-motion. A screen reader gets every spot's card as a list.
 */

/** Where the line rests, in per cent of the picture showing "after" (from the left): nearly all "before", with a sliver of "after" to show there is one. */
const REST = 12;
/** From this much "after" showing, the line under the picture says what the work leaves. */
const SHOWN_FROM = 25;

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;

/** A spot's card, in words: the same for the eye and for a screen reader. */
function cardWords(f: HeroFinding): { plan: string; cost: string | null } {
  const plan = f.own ? f.does : `Counted in the plan's “${f.lineLabel}” line, with the siding and paint: it has no line of its own.`;
  const cost = f.cost ? `${f.own ? "About" : "That whole line: about"} ${money(f.cost.likely)} (typically ${money(f.cost.low)} to ${money(f.cost.high)})` : null;
  return { plan, cost };
}

function Card({ f, done, className = "", style }: { f: HeroFinding; done: boolean; className?: string; style?: React.CSSProperties }) {
  const w = cardWords(f);
  return (
    <div className={`rounded-[12px] border border-[#dfe3e8] bg-white p-3.5 text-left shadow-[0_18px_40px_-18px_rgb(20_24_32_/_0.55)] ${className}`} style={style} data-hero-card={f.id}>
      <p className="flex items-center justify-between gap-2 text-[13px] font-bold text-[#141820]">
        {f.title}
        <span className={`rounded-[4px] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${done ? "bg-good-soft text-good" : "bg-[#fff1ea] text-[#a23a1a]"}`}>{done ? "After the work" : "Needs work"}</span>
      </p>
      <p className="mt-2 text-[13px] leading-snug text-[#3d4452]">
        <span className="font-semibold text-[#141820]">The photos show:</span> {f.shows}
      </p>
      <p className="mt-1.5 text-[13px] leading-snug text-[#3d4452]">
        <span className="font-semibold text-[#141820]">The plan:</span> {w.plan} {f.own ? f.reason : ""}
      </p>
      {w.cost && (
        <p className="tabular mt-2 border-t border-[#edf0f4] pt-2 text-[13px] font-semibold text-[#141820]" data-hero-cost>
          {w.cost}
        </p>
      )}
    </div>
  );
}

export function HeroHouse() {
  const now = useSampleNow();
  // The spots are read for the sample deal's house as it starts: its resale value, the planner's lines.
  const findings = useMemo(() => heroFindings(sampleAtStart().deal.arv), []);
  /** How much of the picture shows "after", from its left edge: the line stands there, and the slider says the same. */
  const [after, setAfter] = useState(REST);
  const [open, setOpen] = useState<HeroFinding["id"] | null>(null);
  const [pinned, setPinned] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const id = useId();

  const shown = after >= SHOWN_FROM;
  const tone = toneOf(now.standing);
  const t = TONE[tone];
  const active = findings.find((f) => f.id === open) ?? null;

  const follow = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r && r.width > 0) setAfter(Math.round(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100))));
  };
  const close = () => {
    setOpen(null);
    setPinned(false);
  };

  return (
    <figure id="see-house" className="fade-up mx-auto w-full min-w-0 max-w-[760px] scroll-mt-6 lg:max-w-none" data-hero-house onKeyDown={(e) => e.key === "Escape" && close()}>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
        <p className="text-sm font-bold text-[#141820]">What RenoFlip sees in a listing&apos;s photos</p>
        <span className="rounded-[4px] border border-[#dfdce7] bg-[#f5f3f8] px-2 py-0.5 text-[11px] font-bold tracking-[0.05em] text-[#5f5871]" data-hero-sample-tag>
          SAMPLE DATA
        </span>
      </div>

      <div
        ref={box}
        className="relative w-full select-none overflow-hidden rounded-[18px] bg-[#e9ecf0] shadow-[0_28px_60px_-34px_rgb(20_24_32_/_0.55)]"
        style={{ aspectRatio: "4 / 3" }}
        // A press on the picture itself (not on a spot or the handle) puts an open card away.
        onPointerDown={(e) => {
          if (!(e.target as HTMLElement).closest("[data-hero-spot], [data-hero-handle]")) close();
        }}
        data-hero-picture
      >
        {/* The file is twice as wide as the box (before | after): sized for that, and the one the page loads first. */}
        <Image src={exterior} alt="Illustration of a tired one-storey house before any work: moss on the roof, faded siding, an overgrown yard" fill preload fetchPriority="high" draggable={false} placeholder="blur" sizes={HERO_PICTURE_SIZES} className="object-cover object-left" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - after}% 0 0)` }}>
          <Image src={exterior} alt="The same illustrated house after the work: a clean roof, fresh paint, a new door and a tidy yard" fill loading="eager" draggable={false} sizes={HERO_PICTURE_SIZES} className="object-cover object-right" />
        </div>

        <span className="pointer-events-none absolute right-3 top-3 z-[15] rounded-[4px] bg-black/70 px-2 py-1 text-[11px] font-semibold leading-tight text-white" data-hero-picture-label>
          AI-generated illustration: not a real house
        </span>

        {/* The line between before and after, and its handle. */}
        <span className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${after}%` }} aria-hidden />
        <span
          className="absolute top-1/2 z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border border-white/80 bg-[#141820]/90 text-white shadow-[0_6px_18px_rgb(0_0_0_/_0.35)]"
          style={{ left: `${Math.max(5, Math.min(95, after))}%` }}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            close();
          }}
          onPointerMove={(e) => {
            if (dragging.current) follow(e.clientX);
          }}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          aria-hidden
          data-hero-handle
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 7-5 5 5 5M15 7l5 5-5 5" />
          </svg>
        </span>

        {/* The spots. One the line has passed stands on the "after": its work is done there. */}
        {findings.map((f, i) => {
          const done = f.x < after;
          const on = open === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className="group absolute z-20 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none"
              style={{ left: `${f.x}%`, top: `${f.y}%` }}
              aria-label={`${f.title}: what the photos show, the work and its cost`}
              aria-expanded={on}
              aria-controls={`${id}-card`}
              onMouseEnter={() => !pinned && setOpen(f.id)}
              onMouseLeave={() => !pinned && setOpen(null)}
              onFocus={() => !pinned && setOpen(f.id)}
              onBlur={() => !pinned && setOpen(null)}
              onClick={() => {
                if (on && pinned) close();
                else {
                  setOpen(f.id);
                  setPinned(true);
                }
              }}
              data-hero-spot={f.id}
              data-done={done}
            >
              <span className="rf-spot pointer-events-none absolute h-6 w-6 rounded-full bg-white" style={{ animationDelay: `${0.9 + i * 0.18}s` }} aria-hidden />
              <span
                className={`relative flex h-6 w-6 items-center justify-center rounded-full border-2 shadow-[0_3px_10px_rgb(0_0_0_/_0.4)] motion-safe:transition-transform motion-safe:duration-150 group-hover:scale-110 group-focus-visible:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-orange group-focus-visible:ring-offset-2 ${
                  on ? "border-white bg-[#141820] text-white" : done ? "border-white bg-good text-white" : "border-white bg-white text-[#141820]"
                }`}
              >
                <Icon name={done ? "check" : "plus"} className="h-3.5 w-3.5" strokeWidth={2.6} />
              </span>
            </button>
          );
        })}

        {/* The open spot's card, beside it, from a tablet up. On a phone it stands under the picture (below). */}
        {active && (
          <Card
            f={active}
            done={active.x < after}
            className="pointer-events-none absolute z-40 hidden w-[258px] sm:block"
            style={{
              ...(active.x < 55 ? { left: `calc(${active.x}% + 26px)` } : { right: `calc(${100 - active.x}% + 26px)` }),
              ...(active.y < 50 ? { top: `calc(${active.y}% - 14px)` } : { bottom: `calc(${100 - active.y}% - 14px)` }),
            }}
          />
        )}
      </div>

      {/* The card on a phone, or the invitation to open one. */}
      <div id={`${id}-card`} className="mt-3 sm:hidden" data-hero-card-slot>
        {active ? <Card f={active} done={active.x < after} /> : <p className="px-0.5 text-[13px] text-[#596170]">Tap a spot on the house to see what RenoFlip reads there.</p>}
      </div>

      {/* Before and after: the slider a keyboard and a screen reader use. */}
      <div className="mt-3 flex items-center gap-3 text-[13px] font-semibold text-[#3d4452]">
        <button type="button" onClick={() => setAfter(0)} className="min-h-9 shrink-0 rounded-[7px] px-1.5 underline-offset-4 hover:underline">
          Before
        </button>
        <input type="range" min={0} max={100} value={after} onChange={(e) => setAfter(Number(e.target.value))} className="range min-w-0 flex-1" aria-label="Show the house before or after the work" aria-valuetext={`${after}% of the picture shows the house after the work`} data-hero-slider />
        <button type="button" onClick={() => setAfter(100)} className="min-h-9 shrink-0 rounded-[7px] px-1.5 underline-offset-4 hover:underline">
          After the work
        </button>
      </div>

      {/* The sample deal's own line, as it stands now. What the work leaves shows once the "after" does. */}
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 rounded-[12px] border border-[#e0e4e9] bg-white px-4 py-3 sm:grid-cols-[auto_1fr]" data-hero-line data-shown={shown}>
        <p className="col-span-2 sm:col-span-1 sm:border-r sm:border-[#edf0f4] sm:pr-5">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5d6574]">{now.price === now.asking ? "For sale at" : "Your price"}</span>
          <strong className="tabular block text-[19px] font-semibold leading-tight tracking-[-0.03em] text-[#141820]" data-hero-price>
            {money(now.price)}
          </strong>
        </p>
        <div className="relative col-span-2 min-w-0 sm:col-span-1">
          {/* Before the "after" shows: what dragging does. Never the only way to the numbers: they follow for a screen reader, and stand in the sample below. */}
          <p className={`absolute inset-0 flex items-start text-[13px] leading-snug text-[#596170] motion-safe:transition-opacity motion-safe:duration-300 sm:items-center ${shown ? "pointer-events-none opacity-0" : "opacity-100"}`} aria-hidden>
            Drag the line to the right: see the house after the work, and what the sample leaves.
          </p>
          <dl className={`grid grid-cols-3 gap-x-3 motion-safe:transition-opacity motion-safe:duration-300 ${shown ? "opacity-100" : "opacity-0"}`} data-hero-after>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5d6574]">Put in</dt>
              <dd className="tabular text-[15px] font-semibold leading-tight tracking-[-0.02em] text-[#141820] sm:text-[19px]" data-hero-putin>
                {money(now.deal.rehabWithReserve)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5d6574]">Sells for about</dt>
              <dd className="tabular text-[15px] font-semibold leading-tight tracking-[-0.02em] text-[#141820] sm:text-[19px]" data-hero-resale>
                {money(now.deal.arv)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5d6574]">You make about</dt>
              <dd className={`tabular text-[15px] font-semibold leading-tight tracking-[-0.02em] sm:text-[19px] ${t.text}`} data-hero-profit data-tone={tone}>
                {signed(now.deal.profit)}
              </dd>
              <dd className="mt-1">
                <ToneChip tone={tone} standing={now.standing} words={toneWords(now.standing, false)} />
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <figcaption className="mt-2 px-0.5 text-xs leading-relaxed text-[#626a77]" data-hero-picture-note>
        An AI-generated illustration, not a photo of a real house or of a finished project. What each spot says is sample data: the reading is made up, and the work and its cost are worked out by RenoFlip&apos;s own engine, as on a result. The line is the {now.level.toLowerCase()} sample below, inside and out.
      </figcaption>

      {/* Every spot, for a screen reader: the cards as a list. */}
      <ul className="sr-only" data-hero-list>
        {findings.map((f) => {
          const w = cardWords(f);
          return (
            <li key={f.id}>
              {f.title}. The photos show: {f.shows} The plan: {w.plan} {f.own ? f.reason : ""} {w.cost ?? ""}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
