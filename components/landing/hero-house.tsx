"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import exterior from "@/public/brand/concept-exterior.jpg";
import { toneOf, toneWords } from "@/lib/engine/deal-line";
import { heroFindings, SAMPLE_COST_WORDS, type HeroFinding } from "@/lib/engine/sample-house";
import { Icon } from "@/components/ui/icon";
import { TONE, ToneChip } from "@/components/ui/tone";
import { HERO_PICTURE_SIZES } from "./hero-band";
import { sampleAtStart, useSampleNow } from "./sample-deal";
import { Roll } from "./roll";

/*
 * The first screen's picture: "a sample of what RenoFlip points out". A made-up rambler (public/brand/concept-exterior.jpg:
 * an AI-generated illustration, its "before" on the left half and its "after" on the right, each the box's own shape),
 * with five spots on it. A spot opens a small card: a made-up reading of the illustration there, the work a plan does,
 * and its cost.
 *
 * Nothing on it is typed as a result. The reading at each spot is the sample's input (RenoFlip did not read it); the
 * work, its reason and its cost are a plan's own lines from the planner a result runs on (lib/engine/sample-house.ts),
 * for the sample deal's house at the market-ready level, at the planner's placeholder rates; the line under the picture
 * is the sample deal's own, as it stands now (useSampleNow: the panel below moves it). The set is marked SAMPLE DATA,
 * and the picture says it is an AI-generated illustration, not a real house.
 *
 * As in the kitchen comparison further down, "before" is on the left and "after" comes in from the right: the line
 * between them is dragged by its handle (mouse, finger or pen) or moved with the slider under the picture (arrow keys,
 * and what a screen reader uses). Nothing moves by itself; the spots' rings open out twice on load and are still under
 * prefers-reduced-motion. A screen reader gets every spot's card as a list.
 */

/**
 * Where the line rests, in per cent of the picture from its left edge: half "before", half "after" (the redesign of
 * 2026-12-01), so the house after the work, and what the sample leaves, are there from the first second.
 */
const REST = 50;
/** From this much "after" showing, the line under the picture says what the work leaves. */
const SHOWN_FROM = 25;
/** How far down the picture the line's handle stands: below the house's windows and door, above the yard's spot. */
const HANDLE_Y = 68;
/** Room kept between an open card and the picture's edge, and between the card and its spot. */
const EDGE = 8;
const GAP = 24;

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;

/** A spot's card, in words: the same for the eye and for a screen reader. */
function cardWords(f: HeroFinding): { plan: string; cost: string | null } {
  const plan = f.own ? f.does : `Counted in the plan's “${f.lineLabel}” line, with the siding and paint: it has no line of its own.`;
  const cost = f.cost ? `${f.own ? "About" : "That whole line: about"} ${money(f.cost.likely)} (${money(f.cost.low)} to ${money(f.cost.high)})` : null;
  return { plan, cost };
}

function Card({ f, done, id, className = "", style, cardRef }: { f: HeroFinding; done: boolean; id?: string; className?: string; style?: React.CSSProperties; cardRef?: React.Ref<HTMLDivElement> }) {
  const w = cardWords(f);
  return (
    <div ref={cardRef} id={id} className={`rounded-[12px] border border-[#dfe3e8] bg-white p-3.5 text-left shadow-[0_18px_40px_-18px_rgb(20_24_32_/_0.55)] ${className}`} style={style} data-hero-card={f.id}>
      <p className="flex items-center justify-between gap-2 text-[13px] font-bold text-[#141820]">
        {f.title}
        <span className={`rounded-[4px] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${done ? "bg-good-soft text-good" : "bg-[#fff1ea] text-[#a23a1a]"}`}>{done ? "After the work" : "Needs work"}</span>
      </p>
      <p className="mt-2 text-[13px] leading-snug text-[#3d4452]">
        <span className="font-semibold text-[#141820]">Sample reading:</span> {f.shows}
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

/** Whether the screen is wide enough for a card to stand on the picture (Tailwind's sm, 640 px), else under it. */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 640px)");
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function HeroHouse() {
  const now = useSampleNow();
  // The spots are read for the sample deal's house as it starts: its resale value, the planner's lines.
  const findings = useMemo(() => heroFindings(sampleAtStart().deal.arv), []);
  /** Where the line stands, in per cent of the picture from its left edge: "before" to its left, "after" to its right. */
  const [line, setLine] = useState(REST);
  const [open, setOpen] = useState<HeroFinding["id"] | null>(null);
  const [pinned, setPinned] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 });
  const wide = useWide();
  const id = useId();
  const cardId = `${id}-card`;

  const after = 100 - line;
  const shown = after >= SHOWN_FROM;
  const tone = toneOf(now.standing);
  const t = TONE[tone];
  const active = findings.find((f) => f.id === open) ?? null;
  const isDone = (f: HeroFinding) => f.x > line;

  // The picture's size, for placing a card inside it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // An open card stands beside its spot, and always wholly inside the picture: on the side with room, moved up or
  // down as far as it must. It is measured before it is shown, so it never appears cut off.
  useLayoutEffect(() => {
    const c = card.current;
    if (!active || !c || boxSize.w === 0) {
      setPlace(null);
      return;
    }
    const cw = c.offsetWidth;
    const ch = c.offsetHeight;
    const sx = (active.x / 100) * boxSize.w;
    const sy = (active.y / 100) * boxSize.h;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));
    const right = sx + GAP + cw <= boxSize.w - EDGE;
    const left = clamp(right ? sx + GAP : sx - GAP - cw, EDGE, boxSize.w - cw - EDGE);
    const top = clamp(sy - ch / 2, EDGE, boxSize.h - ch - EDGE);
    setPlace({ left, top });
  }, [active, boxSize, wide]);

  const follow = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r && r.width > 0) setLine(Math.round(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100))));
  };
  const close = () => {
    setOpen(null);
    setPinned(false);
  };

  return (
    <figure id="see-house" className="fade-up mx-auto w-full min-w-0 max-w-[760px] scroll-mt-6 lg:max-w-none" data-hero-house onKeyDown={(e) => e.key === "Escape" && close()}>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
        <p className="text-sm font-bold text-[#f3f3ed]">A sample of what RenoFlip points out</p>
        <span className="rounded-[4px] border border-[#454d44] bg-[#1a201b] px-2 py-0.5 text-[11px] font-bold tracking-[0.05em] text-[#c9d2c3]" data-hero-sample-tag>
          SAMPLE DATA
        </span>
      </div>

      <div
        ref={box}
        className="relative w-full select-none overflow-hidden rounded-[20px] bg-[#1a201b] shadow-[0_40px_90px_-40px_rgb(0_0_0_/_0.85)] ring-1 ring-[#343b34]"
        style={{ aspectRatio: "4 / 3" }}
        // A press on the picture itself (not on a spot or the handle) puts an open card away. A click, not a touch:
        // a finger scrolling past over the picture leaves the card where it is.
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("[data-hero-spot], [data-hero-handle]")) close();
        }}
        data-hero-picture
      >
        {/* The file is twice as wide as the box (before | after): sized for that, and the one the page loads first. */}
        <Image src={exterior} alt="Illustration of a tired one-storey house before any work: moss on the roof, faded siding, an overgrown yard" fill preload fetchPriority="high" draggable={false} placeholder="blur" sizes={HERO_PICTURE_SIZES} className="object-cover object-left" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${line}%)` }}>
          <Image src={exterior} alt="The same illustrated house after the work: a clean roof, fresh paint, a new door and a tidy yard" fill loading="eager" draggable={false} sizes={HERO_PICTURE_SIZES} className="object-cover object-right" />
        </div>

        <span className="pointer-events-none absolute left-3 top-3 z-[15] rounded-[4px] bg-black/70 px-2 py-1 text-[11px] font-semibold leading-tight text-white" data-hero-picture-label>
          AI-generated illustration: not a real house
        </span>
        <span className="pointer-events-none absolute bottom-3 left-3 z-[15] rounded-[4px] bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white" data-hero-side="before">
          Before
        </span>
        <span className="pointer-events-none absolute bottom-3 right-3 z-[15] rounded-[4px] bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white" data-hero-side="after">
          After the work
        </span>

        {/* The line between before and after, and its handle (kept wholly inside the picture). */}
        <span className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${line}%` }} aria-hidden />
        <span
          className="absolute z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border border-white/80 bg-[#141820]/90 text-white shadow-[0_6px_18px_rgb(0_0_0_/_0.35)]"
          style={{ left: `clamp(22px, ${line}%, calc(100% - 22px))`, top: `${HANDLE_Y}%` }}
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

        {/* The spots, above the line's handle so each can always be pressed. One the line has passed stands on the "after": its work is done there. */}
        {findings.map((f, i) => {
          const done = isDone(f);
          const on = open === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className="group absolute z-[35] flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none"
              style={{ left: `${f.x}%`, top: `${f.y}%` }}
              aria-label={`${f.title}: a sample reading, the work and its cost`}
              aria-expanded={on}
              aria-controls={on ? cardId : undefined}
              onMouseEnter={() => !pinned && setOpen(f.id)}
              onMouseLeave={() => !pinned && setOpen(null)}
              // Reached with the keyboard, a spot shows its own card: a card pinned on another spot gives way to it.
              onFocus={() => {
                if (open !== f.id) {
                  setOpen(f.id);
                  setPinned(false);
                }
              }}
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

        {/* The open spot's card, on the picture, from a tablet up. On a phone it stands under the picture (below). */}
        {active && wide && (
          <Card
            f={active}
            done={isDone(active)}
            id={cardId}
            cardRef={card}
            className="pointer-events-none absolute z-40 w-[258px]"
            style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
          />
        )}
      </div>

      {/* The card on a phone, or the invitation to open one. */}
      <div className="mt-3 sm:hidden" data-hero-card-slot>
        {active && !wide ? <Card f={active} done={isDone(active)} id={cardId} /> : <p className="px-0.5 text-[13px] text-[#a6ada6]">Tap a spot: a made-up reading on an illustration, priced by RenoFlip&apos;s engine.</p>}
      </div>

      {/* Before and after: the slider a keyboard and a screen reader use. It stands where the line stands. */}
      <div className="mt-3 flex items-center gap-3 text-[13px] font-semibold text-[#e5e7e0]">
        <span className="shrink-0 font-normal text-[#a6ada6]">Drag the line, or this slider</span>
        <input type="range" min={0} max={100} value={line} onChange={(e) => setLine(Number(e.target.value))} className="range min-w-0 flex-1" aria-label="Move the line between before and after" aria-valuetext={`${after}% of the picture shows the house after the work`} data-hero-slider />
      </div>
      <div className="mt-1 flex justify-end gap-1 text-[13px] font-semibold text-[#e5e7e0]" role="group" aria-label="Show the whole house">
        <button type="button" onClick={() => setLine(100)} className="min-h-9 rounded-[7px] px-2 underline-offset-4 hover:underline">
          Before
        </button>
        <span className="self-center text-[#4a514a]" aria-hidden>
          ·
        </span>
        <button type="button" onClick={() => setLine(0)} className="min-h-9 rounded-[7px] px-2 underline-offset-4 hover:underline">
          After the work
        </button>
      </div>

      {/* The sample deal's own line, as it stands now. What the work leaves shows once the "after" does. */}
      <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-2 rounded-[14px] border border-[#343b34] bg-[#1a201b] px-4 py-3.5 sm:grid-cols-[auto_1fr]" data-hero-line data-shown={shown}>
        <p className="col-span-2 sm:col-span-1 sm:border-r sm:border-[#343b34] sm:pr-5">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a6ada6]">{now.price === now.asking ? "For sale at" : "Your price"}</span>
          <strong className="tabular block text-[19px] font-semibold leading-tight tracking-[-0.03em] text-[#f3f3ed] sm:text-[22px]" data-hero-price>
            <Roll value={money(now.price)} />
          </strong>
        </p>
        <div className="relative col-span-2 min-w-0 sm:col-span-1">
          {/* Before the "after" shows: what dragging does. Never the only way to the numbers: they follow for a screen reader, and stand in the sample below. */}
          <p className={`absolute inset-0 flex items-start text-[13px] leading-snug text-[#a6ada6] motion-safe:transition-opacity motion-safe:duration-300 sm:items-center ${shown ? "pointer-events-none opacity-0" : "opacity-100"}`} aria-hidden>
            Drag the line to the left: see the house after the work, and what the sample leaves.
          </p>
          <dl className={`grid grid-cols-3 gap-x-3 motion-safe:transition-opacity motion-safe:duration-300 ${shown ? "opacity-100" : "opacity-0"}`} data-hero-after>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a6ada6]">Put in</dt>
              <dd className="tabular text-[15px] font-semibold leading-tight tracking-[-0.02em] text-[#f3f3ed] sm:text-[22px]" data-hero-putin>
                <Roll value={money(now.deal.rehabWithReserve)} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a6ada6]">Sells for about</dt>
              <dd className="tabular text-[15px] font-semibold leading-tight tracking-[-0.02em] text-[#f3f3ed] sm:text-[22px]" data-hero-resale>
                <Roll value={money(now.deal.arv)} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a6ada6]">You make about</dt>
              <dd className={`tabular text-[15px] font-semibold leading-tight tracking-[-0.02em] sm:text-[22px] ${t.tint}`} data-hero-profit data-tone={tone}>
                <Roll value={signed(now.deal.profit)} />
              </dd>
              <dd className="mt-1">
                <ToneChip tone={tone} standing={now.standing} words={toneWords(now.standing, false)} />
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <figcaption className="mt-2 px-0.5 text-xs leading-relaxed text-[#a6ada6]" data-hero-picture-note>
        An AI-generated illustration, not a photo of a real house or of a finished project. What each spot says is sample data: the reading is made up, and the work and its cost are worked out by RenoFlip&apos;s own engine for the market-ready plan, at {SAMPLE_COST_WORDS}. The spots are the outside lines only; &ldquo;Put in&rdquo; is the {now.level.toLowerCase()} sample&apos;s whole renovation below, inside and out, with its reserve.
      </figcaption>

      {/* Every spot, for a screen reader: the cards as a list. */}
      <ul className="sr-only" data-hero-list>
        {findings.map((f) => {
          const w = cardWords(f);
          return (
            <li key={f.id}>
              {f.title}. Sample reading: {f.shows} The plan: {w.plan} {f.own ? f.reason : ""} {w.cost ?? ""}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
