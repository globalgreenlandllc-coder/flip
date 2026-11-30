"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { PictureRef } from "@/lib/api/pictures";
import type { PictureAllowance } from "@/lib/usage/pictures";
import type { PictureLine, PictureMode } from "@/lib/pictures/prompt";
import type { RoomKind } from "@/lib/engine/rooms";
import type { PhotoFrom } from "@/lib/pictures/listing-photo";
import type { LookId, RoomLook } from "@/lib/pictures/looks";
import { picturesLeft, type RoomPics } from "@/lib/pictures/room-pics";
import { KEEP_UNSAVED_DAYS } from "@/lib/pictures/keep";
import { dealStanding, toneOf } from "@/lib/engine/deal-line";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import { Marks } from "./advisor";

/** The pictures of one result or deal, shared by its room views (components/report/result-view.tsx holds them). */
export interface PictureKit {
  /** Pictures are set up on this site (storage and the picture service). */
  enabled: boolean;
  list: PictureRef[];
  add(ref: PictureRef): void;
  allowance: PictureAllowance | null;
  setAllowance(a: PictureAllowance): void;
  /** The saved deal new pictures are added to; null while the result is not saved (Save then keeps them). */
  dealId: string | null;
}

export const pictureFile = (id: string, file: "after" | "source") => `/api/v1/pictures/${id}/${file}`;

/** The photo's address did not give it (a listing photo its site no longer gives, say). */
class PhotoUnavailable extends Error {}

/** The "before" of a picture, by whose photo it was made from. */
const BEFORE_WORD: Record<PhotoFrom, string> = { own: "Before · your photo", listing: "Before · listing photo", link: "Before · photo from your link" };

/**
 * The room's photo, resized in this browser, as base64 JPEG (long side 1600): what the picture service is given. A
 * listing's photo comes from RenoFlip's own address (lib/api/listing-photo.ts), so the page may draw it like an upload.
 */
async function photoToSend(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new PhotoUnavailable();
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const jpeg: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no jpeg"))), "image/jpeg", 0.88));
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** One picture to ask for: the room, what to draw, and the photo to draw it from (on this screen, or kept with an earlier picture). */
export interface DrawJob {
  room: string;
  kind: RoomKind;
  mode: PictureMode;
  lines: PictureLine[];
  photo: { url: string; from: PhotoFrom; key: string } | null;
  stored: PictureRef | null;
}

/** What asking came to. `again`: the same request is worth sending again (the service was busy or slow; the connection dropped). */
export type DrawOutcome = { ok: true; picture: PictureRef } | { ok: false; message: string; again: boolean };

/**
 * Ask for one picture (POST /api/v1/pictures). The picture is added to the kit and the month's count is brought up to
 * date from the answer, whichever way it went. Every word shown for a picture that was not made is the server's own,
 * so what counted toward the month is said by the one that counted it.
 */
export async function requestPicture(kit: PictureKit, job: DrawJob): Promise<DrawOutcome> {
  try {
    const body: Record<string, unknown> = { roomKind: job.kind, roomLabel: job.room, mode: job.mode, lines: job.mode === "renovate" ? job.lines : [] };
    if (kit.dealId) body.dealId = kit.dealId;
    if (job.photo) {
      try {
        body.photo = await photoToSend(job.photo.url);
      } catch (err) {
        const from = job.photo.from;
        if (from === "own") return { ok: false, again: false, message: "This photo could not be read in your browser. Use a JPEG or PNG photo of the room." };
        return err instanceof PhotoUnavailable
          ? { ok: false, again: true, message: `${from === "listing" ? "The listing's site" : "The site at your link"} did not give this photo just now. Try again in a minute, or add your own photo of the room.` }
          : { ok: false, again: true, message: "The photo could not be read just now. Try again in a minute, or add your own photo of the room." };
      }
      body.photoFrom = job.photo.from;
      body.photoKey = job.photo.key;
    } else if (job.stored) {
      body.from = job.stored.id;
      body.photoFrom = job.stored.photo ?? "own";
      if (job.stored.photoKey) body.photoKey = job.stored.photoKey;
    } else {
      return { ok: false, again: false, message: "There is no photo of this room here to draw from. Add your own photo of it first." };
    }
    const res = await fetch("/api/v1/pictures", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as { picture?: PictureRef; allowance?: PictureAllowance | null; error?: string; again?: boolean } | null;
    if (json?.allowance) kit.setAllowance(json.allowance);
    if (!res.ok || !json?.picture) return { ok: false, again: json ? json.again === true : true, message: json?.error ?? "The picture could not be made just now. Nothing is known to have been counted." };
    kit.add(json.picture);
    return { ok: true, picture: json.picture };
  } catch {
    return { ok: false, again: true, message: "The picture could not be made just now: the connection dropped. Check it and try again." };
  }
}

/** Which look of a room is on show: the photo as it is, one of its looks, the staged picture, or a picture drawn for an earlier choice of work. */
export type LookTab = "now" | LookId | "stage" | "earlier";

const resetDay = (a: PictureAllowance) => new Date(`${a.resetsOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/**
 * The month's pictures as a small counter beside the buttons ("9 of 10 left"): amber when two or fewer are left, and
 * when none is left it says when the count starts again. Every number is the server's own (the limits it enforces).
 */
export function AllowanceCounter({ allowance, kind }: { allowance: PictureAllowance | null; kind: "picture" | "stage" }) {
  if (!allowance) return null;
  const what = kind === "stage" ? "staged pictures" : "renovation pictures";
  const { limit } = allowance[kind];
  const left = picturesLeft(allowance, kind);
  if (left === null) {
    return (
      <span className="text-xs text-ink-500" title={`${limit} ${what} a month, free on your plan`} data-picture-allowance>
        {limit} a month
      </span>
    );
  }
  const low = left <= 2;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold ${low ? "text-thin" : "text-ink-700"}`} title={`${left} of ${limit} ${what} left this month, free on your plan`} data-picture-allowance data-picture-allowance-low={low ? "" : undefined}>
      {low && <Icon name="alert" className="h-3.5 w-3.5" strokeWidth={2} />}
      {left} of {limit} left
      <span className="sr-only"> {what} this month</span>
      {left === 0 && <span className="font-normal"> · starts again {resetDay(allowance)}</span>}
    </span>
  );
}

/**
 * "About these pictures": everything a person must be able to find about a room's AI pictures, in one place (an "i"
 * button; Escape or a click outside closes it). The same facts are in the landing page's FAQ. The panel is placed by
 * the nearest positioned ancestor, which the viewer makes the full width of the picture column.
 */
export function AboutPictures({ allowance, photoFrom }: { allowance: PictureAllowance | null; photoFrom: PhotoFrom | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  const from =
    photoFrom === "listing"
      ? "Here they are drawn from the listing's own photo. A copy of it is kept with each picture made from it, privately, for your own evaluation."
      : photoFrom === "link"
        ? "Here they are drawn from the photo at your link. A copy of it is kept with each picture made from it, privately, for your own evaluation."
        : "The photo a picture was made from is kept with it.";
  return (
    <span ref={wrap} className="print:hidden">
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 rounded-md text-xs font-semibold text-ink-700 hover:text-ink-950" data-picture-info>
        <Icon name="info" className="h-4 w-4" />
        About these pictures
      </button>
      {open && (
        <div id={id} role="dialog" aria-label="About these pictures" className="absolute left-0 top-full z-30 mt-2 w-full max-w-md rounded-[12px] border border-ink-200 bg-white p-4 text-left text-xs leading-relaxed text-ink-700 shadow-lg" data-picture-info-panel>
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-bold text-ink-950">About these pictures</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                button.current?.focus();
              }}
              aria-label="Close"
              className="-mr-1 -mt-1 rounded-md p-1 text-ink-500 hover:text-ink-950"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
          <ul className="mt-2 space-y-2">
            <li>
              <strong className="text-ink-950">Drawn by AI from a photo of the room.</strong> The photo is sent to OpenAI to draw the picture. {from}
            </li>
            <li>
              <strong className="text-ink-950">A concept, not a promise.</strong> A picture shows a possible look. It is not the result you will get, and it says nothing about the house&apos;s condition, hidden problems or value. Each one says &ldquo;AI concept&rdquo; on the picture itself.
            </li>
            <li>
              <strong className="text-ink-950">Staged pictures renovate nothing.</strong> Say a picture is virtually staged wherever you use it, as many listing rules require.
            </li>
            <li>
              <strong className="text-ink-950">Who can see them.</strong> You, and RenoFlip&apos;s owner, who runs the site. Nobody else.
            </li>
            <li>
              <strong className="text-ink-950">How many.</strong>{" "}
              {allowance
                ? `${allowance.picture.limit} renovation pictures and ${allowance.stage.limit} staged ones a month, free on your plan${allowance.unread ? "" : `; the count starts again on ${resetDay(allowance)}`}.`
                : "Renovation and staged pictures have a monthly allowance, free on your plan."}{" "}
              A try the picture service may have charged for counts, even when no picture came back; one it turned away or was too busy for does not.
            </li>
            <li>
              <strong className="text-ink-950">How long they are kept.</strong> A saved deal keeps its pictures. Pictures on a result you have not saved are deleted once they are over {KEEP_UNSAVED_DAYS} days old, the next time you make a picture.
            </li>
          </ul>
        </div>
      )}
    </span>
  );
}

/**
 * Before and after of one picture, laid one over the other, with a slider (arrow keys work on it). `reveal`: the
 * picture was just drawn, so the line sweeps across it once and comes to rest in the middle (not when the person asked
 * for less motion), and `onRevealed` is called when it has: the sweep is for a new picture, once, not for every time it
 * is looked at again. `onMissing` is called when either file is not there any more (a picture cleaned away from a
 * result left unsaved for a week).
 */
function BeforeAfter({ before, after, label, beforeLabel, reveal, onRevealed, onMissing }: { before: string; after: string; label: string; beforeLabel: string; reveal: boolean; onRevealed(): void; onMissing(): void }) {
  const [split, setSplit] = useState(reveal ? 100 : 50);
  // The latest "it has been revealed", for the sweep's last frame (the sweep itself starts once).
  const revealed = useRef(onRevealed);
  useEffect(() => {
    revealed.current = onRevealed;
  });
  useEffect(() => {
    if (!reveal) return;
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      // Across to the far side in the first part, then back to the middle.
      const t = still ? 1 : Math.min(1, (now - start) / 1500);
      const out = Math.min(1, t / 0.62);
      const back = Math.max(0, (t - 0.62) / 0.38);
      const ease = (x: number) => 1 - (1 - x) ** 3;
      setSplit(Math.round(100 - 92 * ease(out) + 42 * ease(back)));
      if (t < 1) frame = requestAnimationFrame(step);
      else revealed.current();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [reveal]);
  return (
    <div className="space-y-2" data-picture-viewer>
      <div className="relative overflow-hidden rounded-[12px] bg-ink-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt="The photo of the room the picture was made from, as it is" className="block w-full" onError={onMissing} data-picture-before />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={after} alt={`${label}: the same photo after the work, drawn by AI`} className="h-full w-full object-fill" onError={onMissing} data-picture-after />
        </div>
        <span className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${split}%` }} aria-hidden />
        <span className="absolute left-3 top-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white" data-picture-before-label>
          {beforeLabel}
        </span>
        <span className="absolute right-3 top-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white" data-picture-label>
          {label}
        </span>
      </div>
      <label className="flex items-center gap-3 text-xs text-ink-500 print:hidden">
        <span className="shrink-0">Before</span>
        <input
          type="range"
          min={0}
          max={100}
          value={split}
          onChange={(e) => setSplit(Number(e.target.value))}
          className="range min-w-0 flex-1"
          aria-label="Compare the photo with the AI picture"
          aria-valuetext={`${100 - split}% of the picture shows the AI concept`}
          data-picture-slider
        />
        <span className="shrink-0">After</span>
      </label>
    </div>
  );
}

/** The room's photo while its picture is being drawn: a light sweeping over it, and the wait said in words. */
function Drawing({ photo, what }: { photo: ReactNode; what: string }) {
  return (
    <div className="relative overflow-hidden rounded-[12px]" data-picture-busy>
      {/* The sweep's keyframes travel with the component, so no shared stylesheet is touched. */}
      <style href="rf-picture-sweep" precedence="default">{`@keyframes rf-picture-sweep{from{transform:translateX(-100%)}to{transform:translateX(100%)}}@media (prefers-reduced-motion:reduce){.rf-picture-sweep{animation:none!important;opacity:.35}}`}</style>
      {photo}
      <div className="pointer-events-none absolute inset-0 bg-ink-950/25" aria-hidden>
        <div className="rf-picture-sweep absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent" style={{ animation: "rf-picture-sweep 1.6s linear infinite" }} />
      </div>
      <p className="absolute inset-x-3 bottom-3 rounded-md bg-black/70 px-3 py-2 text-xs font-semibold text-white" role="status">
        Drawing {what}… about 10 to 30 seconds.
      </p>
    </div>
  );
}

/** Why a picture was not made, said in place: the server's own words, and "Try again" where trying again can help. */
export interface PictureNote {
  message: string;
  /** The look to ask for again; null when asking again changes nothing. */
  again: LookTab | null;
}

/** "a", "a and b", "a, b and c". */
const listWords = (items: string[]) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

const workWords = (work: RoomLook["work"]) => work.map((w) => `${w.label} ${w.work === "refresh" ? "refreshed" : w.work === "replace" ? "replaced" : "redone"}`).join(" · ");

/**
 * A look's figures, the engine's own (lib/pictures/looks.ts): what its lines cost, what they add to the resale, and
 * the profit with the look in the plan, with the same marks and the same colour rule as everywhere else.
 */
function LookFiguresRow({ look, demo, untested }: { look: RoomLook; demo: boolean; untested: boolean }) {
  const f = look.figures;
  if (!f) return null;
  const standing = dealStanding(f.deal);
  const shared = f.lines.filter((l) => l.shared);
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Costs</dt>
          <dd className="tabular mt-0.5 font-bold text-ink-950" data-look-cost>
            {money(f.cost)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Adds about</dt>
          <dd className="tabular mt-0.5 font-bold text-ink-950" data-look-adds>
            {money(f.valueAdded)}
            <Marks demo={demo} untested={untested} estimate={!demo} />
          </dd>
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Profit with it</dt>
          <dd className={`tabular mt-0.5 font-bold ${TONE[toneOf(standing)].text}`} data-look-profit>
            {money(f.deal.profit)}
            <Marks demo={demo} untested={untested} estimate={!demo && f.resaleEstimated} />
          </dd>
        </div>
      </dl>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-700">
        <StandingChip standing={standing} />
        {f.vsPlan !== null && Math.round(f.vsPlan) !== 0 && (
          <span className="tabular" data-look-vs-plan>
            {money(Math.abs(f.vsPlan))} {f.vsPlan > 0 ? "more" : "less"} than your plan now
          </span>
        )}
      </p>
      <p className="text-xs text-ink-500" data-look-lines>
        {f.lines.map((l) => `${l.label} ${money(l.cost)}`).join(" · ")}
        {shared.length > 0 ? `. ${listWords(shared.map((l, i) => (i === 0 ? l.label : l.label.toLowerCase())))} ${shared.length === 1 ? "covers" : "cover"} more than this room and ${shared.length === 1 ? "is" : "are"} counted once in the plan.` : "."}
      </p>
    </div>
  );
}

/**
 * A room's picture viewer (2026-11-30): its photo as it is ("Now"), then the looks it could have — after a cosmetic
 * refresh, after a full remodel, as the plan has it when that is neither — and staged. A look shows what it costs and
 * what it does to the deal beside its picture, and "Use this look in my plan" sets the plan's own lines (the same
 * state as the Leave / Refresh / Replace buttons). A look already drawn is shown, not drawn (and paid for) twice; one
 * drawn for an earlier choice of work is shown as that, with the way to draw it again. The photo is the one the room
 * view shows: the person's own, the listing's, or one they added there; a picture's "before" is always the photo it
 * was made from, as kept with it.
 *
 * The state (which look is on show, what is being drawn, what went wrong) is the room views' own, so the whole-house
 * run and the rooms' tiles see the same.
 */
export function RoomPicture(p: {
  kit: PictureKit | null;
  room: string;
  kind: RoomKind;
  looks: RoomLook[];
  pics: RoomPics;
  /** The photo on show; null when this screen has none of the room. */
  photo: { url: string; from: PhotoFrom; key: string } | null;
  photoNode: ReactNode;
  addPhoto: ReactNode;
  tab: LookTab;
  onTab(tab: LookTab): void;
  /** What is being drawn for this room now. */
  busy: LookTab | null;
  /** Drawing is held while the whole-house run is going. */
  held: boolean;
  note: PictureNote | null;
  /** A picture of this room is no longer kept. */
  lost: boolean;
  /** Pictures just drawn and not yet looked at: the reveal of each sweeps once. */
  fresh: string[];
  onRevealed(id: string): void;
  onDraw(tab: LookTab): void;
  /** Put a look in the plan; null where the result cannot be changed in Deal Studio. */
  onUse: ((look: RoomLook) => void) | null;
  onMissing(id: string): void;
  demo: boolean;
  untested: boolean;
}) {
  const { kit, looks, pics } = p;
  const [compare, setCompare] = useState(false);
  const enabled = !!kit && kit.enabled;
  const canSend = !!p.photo || !!pics.stored;
  const planLook = looks.find((l) => l.inPlan) ?? null;
  // A picture drawn for an earlier choice of work shows where the plan's look is, until that look is drawn; else in a place of its own.
  const earlierOnPlan = !!pics.earlier && !!planLook && !pics.byLook[planLook.id];
  const tabs: { id: LookTab; label: string; drawn: boolean; inPlan: boolean }[] = [
    { id: "now", label: "Now", drawn: false, inPlan: false },
    ...looks.map((l) => ({ id: l.id as LookTab, label: l.label, drawn: !!pics.byLook[l.id], inPlan: l.inPlan })),
    ...((enabled && canSend) || pics.stage ? [{ id: "stage" as LookTab, label: "Staged", drawn: !!pics.stage, inPlan: false }] : []),
    ...(pics.earlier && !earlierOnPlan ? [{ id: "earlier" as LookTab, label: "Earlier picture", drawn: true, inPlan: false }] : []),
  ];
  const tab: LookTab = tabs.some((t) => t.id === p.tab) ? p.tab : "now";
  const look = looks.find((l) => l.id === tab) ?? null;
  const exact = look ? (pics.byLook[look.id] ?? null) : null;
  const shown: PictureRef | null = tab === "stage" ? pics.stage : tab === "earlier" ? pics.earlier : look ? (exact ?? (look.inPlan ? pics.earlier : null)) : null;
  const stale = (!!look && !exact && !!shown) || tab === "earlier";
  const cosmetic = pics.byLook.cosmetic;
  const full = pics.byLook.full;
  const canCompare = !!cosmetic && !!full;
  const comparing = compare && canCompare && (tab === "cosmetic" || tab === "full");
  const staging = tab === "stage";
  const left = picturesLeft(kit?.allowance, staging ? "stage" : "picture");
  const drawing = p.busy === tab;
  const frozen = p.busy !== null || p.held;
  // What the draw button would draw here: the look (or the staging), when it is not drawn yet or was drawn for other work.
  const drawable = enabled && canSend && (staging ? !pics.stage : !!look && !exact);
  const usedUp = left === 0;
  const whatDrawn = staging ? "the staged room" : "this look";
  // From "Now", the look to go to first: the plan's, else the room's first.
  const first = planLook ?? looks[0] ?? null;
  const firstRef = first ? (pics.byLook[first.id] ?? null) : null;
  // A button on show would draw a picture (and use one of the month's).
  const willDraw = drawable || (tab === "now" && !!first && !firstRef && enabled && canSend);

  return (
    <div className="min-w-0 space-y-3" data-room-picture={p.room} data-look-tab={tab}>
      <div role="group" aria-label={`Looks of the ${p.room.toLowerCase()}`} className="flex gap-1.5 overflow-x-auto pb-0.5 print:hidden" data-look-tabs>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => p.onTab(t.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${tab === t.id ? "border-ink-950 bg-ink-950 text-white" : "border-ink-200 bg-white text-ink-900 hover:border-ink-400"}`}
            data-look={t.id}
            data-look-drawn={t.drawn ? "" : undefined}
            data-look-in-plan={t.inPlan ? "" : undefined}
          >
            {t.label}
            {t.inPlan && <span className={`rounded px-1 py-px text-[10px] font-bold ${tab === t.id ? "bg-white/15 text-white" : "bg-ink-100 text-ink-700"}`}>In your plan</span>}
            {t.drawn && t.id !== "earlier" && (
              <>
                <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.2} />
                <span className="sr-only">drawn</span>
              </>
            )}
          </button>
        ))}
        {looks.length === 0 && (
          <span className="flex shrink-0 items-center rounded-lg px-2 text-xs text-ink-500" data-look-none>
            Nothing here needs renovating
          </span>
        )}
      </div>

      {comparing && cosmetic && full ? (
        <div className="grid gap-3 sm:grid-cols-2" data-look-compare>
          {(
            [
              ["cosmetic", cosmetic],
              ["full", full],
            ] as const
          ).map(([id, ref]) => {
            const l = looks.find((x) => x.id === id);
            return (
              <figure key={id} className="min-w-0" data-look-compare-side={id}>
                <div className="relative overflow-hidden rounded-[12px] bg-ink-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pictureFile(ref.id, "after")} alt={`${l?.label ?? id}: the room after the work, drawn by AI`} className="block w-full" onError={() => p.onMissing(ref.id)} />
                  <span className="absolute left-3 top-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white">{l?.label ?? id}</span>
                </div>
                {l?.figures && (
                  <figcaption className="mt-1.5 text-xs text-ink-700">
                    Costs <span className="tabular font-semibold text-ink-950">{money(l.figures.cost)}</span> · profit with it{" "}
                    <span className={`tabular font-semibold ${TONE[toneOf(dealStanding(l.figures.deal))].text}`}>{money(l.figures.deal.profit)}</span>
                    <Marks demo={p.demo} untested={p.untested} estimate={!p.demo && l.figures.resaleEstimated} />
                  </figcaption>
                )}
              </figure>
            );
          })}
        </div>
      ) : drawing ? (
        <Drawing photo={p.photoNode} what={whatDrawn} />
      ) : shown ? (
        <BeforeAfter
          key={shown.id}
          before={pictureFile(shown.id, "source")}
          after={pictureFile(shown.id, "after")}
          label={shown.mode === "stage" ? "AI concept · virtually staged" : "AI concept"}
          beforeLabel={BEFORE_WORD[shown.photo ?? "own"]}
          reveal={p.fresh.includes(shown.id)}
          onRevealed={() => p.onRevealed(shown.id)}
          onMissing={() => p.onMissing(shown.id)}
        />
      ) : (
        p.photoNode
      )}

      {shown && !comparing && !drawing && (
        <p className="text-xs text-ink-500" data-picture-about>
          {shown.mode === "stage" ? "Staged, nothing renovated. Say it is virtually staged wherever you use it." : <>Shows: {shown.work}.</>}
          {stale && (
            <span className="text-thin" data-picture-stale>
              {" "}
              Drawn for an earlier choice of work.
            </span>
          )}
        </p>
      )}
      {p.lost && !shown && !drawing && (
        <p className="text-xs text-ink-700" role="status" data-picture-gone>
          A picture of this room is no longer kept: pictures on a result that was not saved are deleted once they are over {KEEP_UNSAVED_DAYS} days old.
        </p>
      )}

      {look && (
        <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-3.5" data-look-card={look.id}>
          <p className="text-sm font-bold text-ink-950">
            {look.label}
            <span className="font-normal text-ink-700">: {workWords(look.work)}</span>
          </p>
          <div className="mt-2.5">
            {look.figures ? <LookFiguresRow look={look} demo={p.demo} untested={p.untested} /> : <p className="text-xs text-ink-500">This result&apos;s plan cannot be changed in Deal Studio, so this look is a picture only.</p>}
          </div>
          {p.onUse && (
            <div className="mt-3 print:hidden">
              {look.inPlan ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-950" data-look-in-plan-note>
                  <Icon name="check" className="h-4 w-4" strokeWidth={2.2} />
                  In your plan
                </span>
              ) : (
                <button type="button" onClick={() => p.onUse?.(look)} className="btn-secondary text-sm" data-look-use>
                  Use this look in my plan
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {staging && (
        <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-3.5 text-sm" data-look-card="stage">
          <p className="font-bold text-ink-950">
            Staged<span className="font-normal text-ink-700">: cleared and dressed for listing photos. Nothing is renovated, so the plan and its numbers stay as they are.</span>
          </p>
        </div>
      )}

      <div className="relative space-y-2 print:hidden" data-picture-controls>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {drawable && (
            <button type="button" onClick={() => p.onDraw(tab)} disabled={frozen || usedUp} className="btn-primary text-sm" data-picture-make={staging ? "stage" : "renovate"} data-picture-draw={tab}>
              <Icon name="sparkle" className="h-4 w-4" />
              {staging ? "Stage this room" : stale ? "Draw it for this plan" : "Draw this look"}
            </button>
          )}
          {/* "Now": the first step to a picture is here too, the look the plan has (or the room's first look). */}
          {tab === "now" && first && (firstRef || (enabled && canSend)) && (
            <button
              type="button"
              onClick={() => (firstRef ? p.onTab(first.id) : p.onDraw(first.id))}
              disabled={!firstRef && (frozen || usedUp)}
              className="btn-primary text-sm"
              data-picture-make={firstRef ? undefined : "renovate"}
              data-picture-first={first.id}
            >
              <Icon name="sparkle" className="h-4 w-4" />
              {firstRef ? "See it renovated" : "Draw it renovated"}
            </button>
          )}
          {tab === "now" && first && (firstRef || (enabled && canSend)) && (
            <span className="text-xs text-ink-700" data-picture-first-what>
              {first.inPlan ? (first.id === "plan" ? "As your plan has it" : `${first.label}, as in your plan`) : first.label}
            </span>
          )}
          {willDraw && !usedUp && (
            <span className="text-xs text-ink-500" data-picture-uses>
              Uses 1 picture ·
            </span>
          )}
          {canCompare && (tab === "cosmetic" || tab === "full") && (
            <button type="button" aria-pressed={comparing} onClick={() => setCompare((c) => !c)} className="btn-secondary text-sm" data-look-compare-toggle>
              <Icon name="layers" className="h-4 w-4" />
              {comparing ? "One look at a time" : "Compare looks"}
            </button>
          )}
          {shown && !comparing && !drawing && (
            <a href={`${pictureFile(shown.id, "after")}?download=1`} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-950 underline" data-picture-download>
              <Icon name="download" className="h-3.5 w-3.5" />
              Download
            </a>
          )}
          {enabled && canSend && <AllowanceCounter allowance={kit.allowance} kind={staging ? "stage" : "picture"} />}
          {enabled && <AboutPictures allowance={kit.allowance} photoFrom={p.photo ? p.photo.from : (pics.stored?.photo ?? null)} />}
        </div>
        {p.note && !drawing && (
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-ink-900" role="alert" data-picture-error>
            <Icon name="alert" className="h-3.5 w-3.5 translate-y-0.5 text-thin" strokeWidth={2} />
            <span className="min-w-0 flex-1 basis-56">{p.note.message}</span>
            {p.note.again && (
              <button type="button" onClick={() => p.onDraw(p.note!.again!)} disabled={frozen} className="font-bold text-ink-950 underline" data-picture-retry>
                Try again
              </button>
            )}
          </p>
        )}
        {enabled && !canSend && (
          <p className="text-xs text-ink-700" data-pictures-no-photo>
            No photo of this room is here to draw from. Add your own to picture it.
          </p>
        )}
        {kit && !kit.enabled && (
          <p className="text-xs text-ink-500" data-pictures-off>
            AI pictures of a room after the work are not set up on this site yet.
          </p>
        )}
        {enabled && p.addPhoto}
      </div>
    </div>
  );
}
