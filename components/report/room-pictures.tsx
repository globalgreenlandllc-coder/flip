"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { PictureRef } from "@/lib/api/pictures";
import type { PictureAllowance } from "@/lib/usage/pictures";
import type { PictureLine, PictureMode } from "@/lib/pictures/prompt";
import type { RoomKind } from "@/lib/engine/rooms";
import type { PhotoFrom } from "@/lib/pictures/listing-photo";
import { LOOK_MEANS, type LookFigures, type LookId, type RoomLook } from "@/lib/pictures/looks";
import { picturesLeft, type RoomPics } from "@/lib/pictures/room-pics";
import { KEEP_UNSAVED_DAYS } from "@/lib/pictures/keep";
import { dealStanding, toneOf } from "@/lib/engine/deal-line";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import { Marks } from "./advisor";
import { belowTypicalWords } from "./resale";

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
  /** The analysis result these pictures are of: sent with each picture asked for, and kept with it. */
  resultId?: string | null;
  /** The pictures the save of this result took with it: the deal holds them already. */
  inDeal?: string[];
}

export const pictureFile = (id: string, file: "after" | "source") => `/api/v1/pictures/${id}/${file}`;

/** The photo's address did not give it (a listing photo its site no longer gives, say). */
class PhotoUnavailable extends Error {}

/** The "before" of a picture, by whose photo it was made from. */
const BEFORE_WORD: Record<PhotoFrom, string> = { own: "Before · your photo", listing: "Before · listing photo", link: "Before · photo from your link" };

/** What every AI picture is, as each one's caption says it on paper (on screen it is under "About these pictures"). */
const CONCEPT_WORDS = "An AI concept of a possible look, not the house's condition, hidden problems or its value.";

/** The element has this photo loaded, at this address. */
function showsPhoto(element: HTMLImageElement, url: string): boolean {
  try {
    return element.complete && element.naturalWidth > 0 && (element.currentSrc || element.src) === new URL(url, window.location.href).href;
  } catch {
    return false;
  }
}

/**
 * The room's photo, resized in this browser, as base64 JPEG (long side 1600): what the picture service is given. The
 * photo already on the screen is used when it is loaded (`element`), so a listing's photo is not fetched from its site
 * a second time for each picture; otherwise it is fetched from its address (a listing's photo comes from RenoFlip's
 * own, lib/api/listing-photo.ts, so the page may draw it like an upload).
 */
async function photoToSend(url: string, element?: HTMLImageElement | null): Promise<string> {
  let bitmap: ImageBitmap;
  // The element only if it shows this very photo now: a room's <img> may have moved on to another of its photos.
  if (element && showsPhoto(element, url)) {
    bitmap = await createImageBitmap(element);
  } else {
    const res = await fetch(url);
    if (!res.ok) throw new PhotoUnavailable();
    bitmap = await createImageBitmap(await res.blob());
  }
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
  /** `element`: the photo as this screen has already loaded it. */
  photo: { url: string; from: PhotoFrom; key: string; element?: HTMLImageElement | null } | null;
  stored: PictureRef | null;
}

/**
 * What asking came to. For a picture not made: `again`, the same request is worth sending again; `why`, it is about
 * the photo itself (the picture service would not draw it, or it could not be read), so that photo is not offered
 * again; `lost`, no answer arrived at all, so the picture may have been drawn and counted all the same.
 */
export type DrawOutcome = { ok: true; picture: PictureRef; sentDealId: string | null; attached: boolean } | { ok: false; message: string; again: boolean; why: "refused" | "photo" | null; lost: boolean };

/** Said when a request's answer never arrived. The truth: the server may have drawn and counted it. */
export const LOST_WORDS = "The connection dropped. The picture may still have been drawn and counted. Try again looks for it first, and draws only if it is not there.";

/**
 * Ask for one picture (POST /api/v1/pictures). The picture is added to the kit and the month's count is brought up to
 * date from the answer, whichever way it went. Every word shown for a picture the server did not make is the server's
 * own, so what counted toward the month is said by the one that counted it.
 */
export async function requestPicture(kit: PictureKit, job: DrawJob): Promise<DrawOutcome> {
  const body: Record<string, unknown> = { roomKind: job.kind, roomLabel: job.room, mode: job.mode, lines: job.mode === "renovate" ? job.lines : [] };
  const sentDealId = kit.dealId;
  if (sentDealId) body.dealId = sentDealId;
  if (kit.resultId) body.result = kit.resultId;
  if (job.photo) {
    try {
      body.photo = await photoToSend(job.photo.url, job.photo.element);
    } catch (err) {
      const from = job.photo.from;
      if (from === "own") return { ok: false, again: false, why: "photo", lost: false, message: "This photo could not be read in your browser. Use a JPEG or PNG photo of the room." };
      return err instanceof PhotoUnavailable
        ? { ok: false, again: true, why: null, lost: false, message: `${from === "listing" ? "The listing's site" : "The site at your link"} did not give this photo just now. Nothing was drawn or counted. Try again in a minute, or add your own photo of the room.` }
        : { ok: false, again: true, why: null, lost: false, message: "The photo could not be read just now. Nothing was drawn or counted. Try again in a minute, or add your own photo of the room." };
    }
    body.photoFrom = job.photo.from;
    body.photoKey = job.photo.key;
  } else if (job.stored) {
    body.from = job.stored.id;
    body.photoFrom = job.stored.photo ?? "own";
    if (job.stored.photoKey) body.photoKey = job.stored.photoKey;
  } else {
    return { ok: false, again: false, why: null, lost: false, message: "There is no photo of this room here to draw from. Add your own photo of it first." };
  }
  let res: Response;
  try {
    res = await fetch("/api/v1/pictures", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    // Sent, and no answer: nobody here knows whether it was drawn.
    return { ok: false, again: true, why: null, lost: true, message: LOST_WORDS };
  }
  const json = (await res.json().catch(() => null)) as { picture?: PictureRef; attached?: boolean; allowance?: PictureAllowance | null; error?: string; again?: boolean; why?: string } | null;
  if (json?.allowance) kit.setAllowance(json.allowance);
  if (!json) return { ok: false, again: true, why: null, lost: true, message: LOST_WORDS };
  if (!res.ok || !json.picture) {
    return { ok: false, again: json.again === true, why: json.why === "refused" || json.why === "photo" ? json.why : null, lost: false, message: json.error ?? "The picture could not be made just now." };
  }
  kit.add(json.picture);
  return { ok: true, picture: json.picture, sentDealId, attached: json.attached === true };
}

/**
 * The person's pictures of these rooms and photos, of this result (or, made before pictures kept their result, made
 * after `since`, when the lost request was sent), their month, and how many of their pictures are being drawn right
 * now (GET /api/v1/pictures; `drawing` null: not known): asked after a request whose answer never arrived, before the
 * same picture is drawn (and counted) again. Null: it could not be asked.
 */
export async function recentPictures(rooms: string[], keys: string[], result: string | null, since: string | null): Promise<{ pictures: PictureRef[]; allowance: PictureAllowance | null; drawing: number | null } | null> {
  const q = new URLSearchParams();
  for (const r of rooms) q.append("room", r);
  for (const k of keys) q.append("key", k);
  if (result) q.set("result", result);
  if (since) q.set("since", since);
  try {
    const res = await fetch(`/api/v1/pictures${q.size ? `?${q}` : ""}`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { pictures?: PictureRef[]; allowance?: PictureAllowance | null; drawing?: number | null };
    return { pictures: Array.isArray(json.pictures) ? json.pictures : [], allowance: json.allowance ?? null, drawing: typeof json.drawing === "number" ? json.drawing : null };
  } catch {
    return null;
  }
}

/** Add a picture that landed after the result was saved to the deal it became (PUT /api/v1/pictures). */
export async function attachToDeal(id: string, dealId: string): Promise<boolean> {
  try {
    return (await fetch("/api/v1/pictures", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, dealId }) })).ok;
  } catch {
    return false;
  }
}

/**
 * Whether a picture's file is still kept: asked when its image fails to load. "gone": the server says it is not there
 * (404: deleted with an unsaved result after a week). "unknown": anything else — the store could not be read just now,
 * the connection dropped — which is NOT "gone": the picture is kept, is not offered to be drawn again, and its image
 * is tried again.
 */
export async function pictureKept(id: string): Promise<"kept" | "gone" | "unknown"> {
  try {
    const status = await Promise.all((["after", "source"] as const).map(async (file) => (await fetch(pictureFile(id, file), { method: "HEAD", cache: "no-store" })).status));
    if (status.some((s) => s === 404)) return "gone";
    return status.every((s) => s === 200) ? "kept" : "unknown";
  } catch {
    return "unknown";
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
 * "About these pictures": everything a person must be able to find about a room's AI pictures, in one place. A popover:
 * the "i" button opens it and focus goes into it; Escape, a click outside or tabbing past it closes it (Escape gives
 * the button its focus back). The same facts are in the landing page's FAQ. The panel is placed by the nearest
 * positioned ancestor, which the viewer makes the full width of the picture column.
 */
export function AboutPictures({ allowance, photoFrom }: { allowance: PictureAllowance | null; photoFrom: PhotoFrom | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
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
    <span
      ref={wrap}
      className="print:hidden"
      onBlur={(e) => {
        // Tabbed past it (focus went somewhere that is not the button or the panel): it closes.
        if (open && e.relatedTarget instanceof Node && wrap.current && !wrap.current.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button ref={button} type="button" aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 rounded-md text-xs font-semibold text-ink-700 hover:text-ink-950" data-picture-info>
        <Icon name="info" className="h-4 w-4" />
        About these pictures
      </button>
      {open && (
        <div ref={panel} id={id} role="dialog" aria-label="About these pictures" tabIndex={-1} className="absolute left-0 top-full z-30 mt-2 w-full max-w-md rounded-[12px] border border-ink-200 bg-white p-4 text-left text-xs leading-relaxed text-ink-700 shadow-lg outline-none" data-picture-info-panel>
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
 * is looked at again. `onError` is called when either file fails to load (its picture may be gone, or the store may
 * just not have answered: the caller finds out which).
 */
function BeforeAfter({ before, after, label, beforeLabel, reveal, onRevealed, onError }: { before: string; after: string; label: string; beforeLabel: string; reveal: boolean; onRevealed(): void; onError(): void }) {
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
        <img src={before} alt="The photo of the room the picture was made from, as it is" className="block w-full" onError={onError} data-picture-before />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={after} alt={`${label}: the same photo after the work, drawn by AI`} className="h-full w-full object-fill" onError={onError} data-picture-after />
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

/** What a room's busy state is: drawing; looking for a picture whose answer was lost; or waiting for it to land. */
export type BusyPhase = "drawing" | "looking" | "waiting";

/** The room's photo while its picture is being drawn: a light sweeping over it, and the wait said in words. */
function Drawing({ photo, what, phase }: { photo: ReactNode; what: string; phase: BusyPhase }) {
  return (
    <div className="relative overflow-hidden rounded-[12px]" data-picture-busy>
      {/* The sweep's keyframes travel with the component, so no shared stylesheet is touched. */}
      <style href="rf-picture-sweep" precedence="default">{`@keyframes rf-picture-sweep{from{transform:translateX(-100%)}to{transform:translateX(100%)}}@media (prefers-reduced-motion:reduce){.rf-picture-sweep{animation:none!important;opacity:.35}}`}</style>
      {photo}
      <div className="pointer-events-none absolute inset-0 bg-ink-950/25" aria-hidden>
        <div className="rf-picture-sweep absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent" style={{ animation: "rf-picture-sweep 1.6s linear infinite" }} />
      </div>
      <p className="absolute inset-x-3 bottom-3 rounded-md bg-black/70 px-3 py-2 text-xs font-semibold text-white" role="status">
        {phase === "looking"
          ? "Looking for the picture from the earlier try…"
          : phase === "waiting"
            ? "The earlier try is still being drawn… waiting for it, not drawing it again."
            : `Drawing ${what}… about 10 to 30 seconds.`}
      </p>
    </div>
  );
}

/**
 * Why a picture was not made, said in place on the look it is about: the words (the server's own for anything it
 * counted or did not), and "Try again" where trying again can help.
 */
export interface PictureNote {
  /** The look the picture was asked for: the line shows there, not on the room's other looks. */
  tab: LookTab;
  message: string;
  /** Asking again can help. */
  again: boolean;
  /** No answer arrived: the picture may be there all the same, so "Try again" looks for it before it draws. */
  lost?: boolean;
  /** When the lost request was sent (ISO): a picture made before pictures kept their result is it only if made after. */
  sentAt?: string;
}

/** "a", "a and b", "a, b and c". */
const listWords = (items: string[]) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

const workWords = (work: RoomLook["work"]) => work.map((w) => `${w.label} ${w.work === "refresh" ? "refreshed" : w.work === "replace" ? "replaced" : "redone"}`).join(" · ");

/** What a look's profit rests on, in words: no profit is shown beside another on a different resale without them. */
function basisWords(f: LookFigures, inPlan: boolean): string {
  const r = money(f.resale);
  // No sold prices: the person's own value, the same for every look.
  if (f.own) return `On your resale value, ${r}.`;
  if (!inPlan) return f.resaleBasis === "analysis" ? `On the analysis' resale, ${r}.` : `On this look's own estimated resale, ${r}.`;
  if (f.resaleBasis === "analysis") return `On the analysis' resale, ${r}.`;
  if (f.resaleBasis === "estimate") return `On this plan's estimated resale, ${r}.`;
  return `On the resale you ${f.resaleBasis === "mine" ? "typed" : "kept"}, ${r}.`;
}

/**
 * A look's figures, the engine's own (lib/pictures/looks.ts): what its lines cost, what they add to the resale, and
 * the profit with the look in the plan, with the same marks and the same colour rule as everywhere else — and, in
 * words, the resale each profit rests on, so two looks are never read against each other on different bases unawares.
 */
function LookFiguresRow({ look, demo, untested }: { look: RoomLook; demo: boolean; untested: boolean }) {
  const f = look.figures;
  if (!f) return null;
  const standing = dealStanding(f.deal);
  const shared = f.lines.filter((l) => l.shared);
  return (
    <div className="space-y-2">
      <dl className={`grid grid-cols-2 gap-3 text-sm ${f.own ? "" : "sm:grid-cols-3"}`}>
        <div className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Costs</dt>
          <dd className="tabular mt-0.5 font-bold text-ink-950" data-look-cost>
            {money(f.cost)}
          </dd>
        </div>
        {/* No sold prices: nothing says what a part of the work adds to the person's own resale value. */}
        {!f.own && (
          <div className="min-w-0">
            <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Adds about</dt>
            <dd className="tabular mt-0.5 font-bold text-ink-950" data-look-adds>
              {money(f.valueAdded)}
              <Marks demo={demo} untested={untested} estimate={!demo} />
            </dd>
          </div>
        )}
        <div className={`min-w-0 ${f.own ? "" : "col-span-2 sm:col-span-1"}`}>
          <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Profit with it</dt>
          <dd className={`tabular mt-0.5 font-bold ${TONE[toneOf(standing)].text}`} data-look-profit>
            {money(f.deal.profit)}
            <Marks demo={demo} untested={untested} estimate={!demo && f.resaleEstimated} />
          </dd>
        </div>
      </dl>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-700">
        <StandingChip standing={standing} />
        <span data-look-basis>{basisWords(f, look.inPlan)}</span>
      </p>
      {f.onOwnEstimate && (
        <p className="text-xs text-ink-900" data-look-own-estimate>
          The other looks are worked on their own estimated resale. Like for like, on this plan&apos;s own estimate of <span className="tabular">{money(f.onOwnEstimate.resale)}</span>, it would make{" "}
          <span className="tabular font-semibold">{money(f.onOwnEstimate.profit)}</span>.
        </p>
      )}
      {f.vsPlan !== null && Math.round(f.vsPlan) !== 0 && (
        <p className="tabular text-xs text-ink-900" data-look-vs-plan>
          {money(Math.abs(f.vsPlan))} {f.vsPlan > 0 ? "more" : "less"} than your plan {f.vsPlanIsScreen ? "now" : "on its own estimated resale (your plan now uses another resale)"}
        </p>
      )}
      {f.belowTypical.length > 0 && (
        <p className="text-xs font-semibold text-thin" data-look-below-typical>
          It rests on costs below the typical range for the work: {belowTypicalWords(f.belowTypical)}.
        </p>
      )}
      <p className="text-xs text-ink-500" data-look-lines>
        {f.lines.map((l) => `${l.label} ${money(l.cost)}`).join(" · ")}.
        {shared.length > 0 ? ` ${listWords(shared.map((l, i) => (i === 0 ? l.label : l.label.toLowerCase())))} ${shared.length === 1 ? "covers" : "cover"} more than this room and ${shared.length === 1 ? "is" : "are"} counted once in the plan.` : ""}
        {f.required.length > 0 ? ` The cost includes ${listWords(f.required.map((l) => `the ${l.toLowerCase()}`))}, which the plan must redo whatever the look${f.own ? "." : `; ${f.required.length === 1 ? "it is" : "they are"} not in what the look adds.`}` : ""}
      </p>
    </div>
  );
}

/**
 * A room's picture viewer (2026-11-30): its photo as it is ("Now"), then the looks it could have — Refreshed (a
 * cosmetic refresh), Remodeled (a full remodel), as the plan has it when that is neither — and Staged. A look shows
 * what it costs and what it does to the deal beside its picture, and "Use this look in my plan" sets the plan's own
 * lines (the same state as the Leave / Refresh / Replace buttons). A look already drawn is shown, not drawn (and paid
 * for) twice; one drawn for an earlier choice of work is shown as that, with the way to draw it again. The photo is the
 * one the room view shows: the person's own, the listing's, or one they added there; a picture's "before" is always
 * the photo it was made from, as kept with it.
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
  /** What the busy room is doing (drawing, or looking for / waiting for a picture whose answer was lost). */
  phase: BusyPhase;
  /** Drawing is held while the whole-house run is going. */
  held: boolean;
  /** The photo on show cannot be drawn from: the picture service would not ("refused"), or it could not be read ("photo"). */
  blocked: "refused" | "photo" | null;
  note: PictureNote | null;
  /** A picture of this room is no longer kept. */
  lost: boolean;
  /** Pictures just drawn and not yet looked at: the reveal of each sweeps once. */
  fresh: string[];
  onRevealed(id: string): void;
  onDraw(tab: LookTab): void;
  /** "Try again" on the note. */
  onRetry(): void;
  /** Put a look in the plan; null where the result cannot be changed in Deal Studio. */
  onUse: ((look: RoomLook) => void) | null;
  /** A picture's image failed to load. */
  onPictureError(id: string): void;
  /**
   * Why the looks carry no figures, when they do not: "needs-resale", no sold prices and no resale value entered yet
   * (nothing that rests on it is a number); "fixed", the result cannot be changed in Deal Studio.
   */
  noFigures: "needs-resale" | "fixed";
  /** How many times each picture's image has failed to load without being gone; `onReload` asks for it once more. */
  unloaded: Record<string, number>;
  onReload(id: string): void;
  demo: boolean;
  untested: boolean;
}) {
  const { kit, looks, pics } = p;
  const [compare, setCompare] = useState(false);
  const row = useRef<HTMLDivElement>(null);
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
  const usedUp = left === 0;
  // No picture is asked for while one is being drawn for this room, while the whole-house run is going, of a photo
  // that cannot be drawn from, or with none of the month's left.
  const frozen = p.busy !== null || p.held || !!p.blocked || usedUp;
  // What the draw button would draw here: the look (or the staging), when it is not drawn yet or was drawn for other work.
  const drawable = enabled && canSend && (staging ? !pics.stage : !!look && !exact);
  const whatDrawn = staging ? "the staged room" : "this look";
  // From "Now", the look to go to first: the plan's, else the room's first.
  const first = planLook ?? looks[0] ?? null;
  const firstRef = first ? (pics.byLook[first.id] ?? null) : null;
  // A button on show would draw a picture (and use one of the month's).
  const willDraw = drawable || (tab === "now" && !!first && !firstRef && enabled && canSend);
  const note = p.note && p.note.tab === tab && !drawing ? p.note : null;
  // A picture whose image would not load (and is not gone): tried again by itself twice, then on a press.
  const failed = shown ? (p.unloaded[shown.id] ?? 0) : 0;
  const hasPictures = !!(pics.stage || pics.earlier || Object.keys(pics.byLook).length);

  /** Arrow keys move along the looks, as along a row of tabs. */
  const onKey = (e: ReactKeyboardEvent, i: number) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[to % tabs.length];
    p.onTab(next.id);
    row.current?.querySelector<HTMLButtonElement>(`[data-look="${next.id}"]`)?.focus();
  };

  return (
    <div className="min-w-0 space-y-3" data-room-picture={p.room} data-look-tab={tab}>
      {/* The padding gives the focus ring room inside the row's own scrolling edge. */}
      <div ref={row} role="group" aria-label={`Looks of the ${p.room.toLowerCase()}: arrow keys move between them`} className="-m-1 flex gap-1.5 overflow-x-auto p-1 print:hidden" data-look-tabs>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => p.onTab(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${tab === t.id ? "border-ink-950 bg-ink-950 text-white" : "border-ink-200 bg-white text-ink-900 hover:border-ink-400"}`}
            data-look={t.id}
            data-look-drawn={t.drawn ? "" : undefined}
            data-look-in-plan={t.inPlan ? "" : undefined}
          >
            {t.label}
            {t.inPlan && t.id !== "plan" && <span className={`rounded px-1 py-px text-[10px] font-bold ${tab === t.id ? "bg-white/15 text-white" : "bg-ink-100 text-ink-700"}`}>In your plan</span>}
            {t.drawn && t.id !== "earlier" && (
              <>
                <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.2} />
                <span className="sr-only">drawn</span>
              </>
            )}
          </button>
        ))}
      </div>
      {looks.length === 0 && (
        <p className="text-xs text-ink-700 print:hidden" data-look-none>
          The plan has no work in this room that a picture could show.
        </p>
      )}

      {comparing && cosmetic && full ? (
        <div className="grid gap-3 sm:grid-cols-2" data-look-compare>
          {(
            [
              ["cosmetic", cosmetic],
              ["full", full],
            ] as const
          ).map(([id, ref]) => {
            const l = looks.find((x) => x.id === id);
            // Tried again by itself twice, as the single viewer is; then on a press.
            const fails = p.unloaded[ref.id] ?? 0;
            return (
              <figure key={id} className="min-w-0" data-look-compare-side={id}>
                <div className="relative overflow-hidden rounded-[12px] bg-ink-100">
                  {fails < 3 ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={fails} src={pictureFile(ref.id, "after")} alt={`${l?.label ?? id}: the room after the work, drawn by AI`} className="block w-full" onError={() => p.onPictureError(ref.id)} />
                  ) : (
                    <p className="flex aspect-[3/2] flex-col items-start justify-end gap-1 p-3 text-xs text-ink-900" role="status" data-look-compare-unloaded>
                      This picture is kept, but it could not be loaded just now.
                      <button type="button" onClick={() => p.onReload(ref.id)} className="font-bold text-ink-950 underline" data-picture-reload>
                        Load it again
                      </button>
                    </p>
                  )}
                  <span className="absolute left-3 top-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white">{l?.label ?? id}</span>
                </div>
                <figcaption className="mt-1.5 text-xs text-ink-700">
                  {l?.figures && (
                    <>
                      Costs <span className="tabular font-semibold text-ink-950">{money(l.figures.cost)}</span> · profit with it{" "}
                      <span className={`tabular font-semibold ${TONE[toneOf(dealStanding(l.figures.deal))].text}`}>{money(l.figures.deal.profit)}</span>
                      <Marks demo={p.demo} untested={p.untested} estimate={!p.demo && l.figures.resaleEstimated} />{" "}
                      <span data-look-compare-basis>{basisWords(l.figures, l.inPlan).replace(/^On/, "on").replace(/\.$/, "")}</span>
                      {l.figures.onOwnEstimate ? <span data-look-compare-own>{`; on its own estimate, ${money(l.figures.onOwnEstimate.profit)}`}</span> : null}.
                    </>
                  )}
                  <span className="hidden print:inline"> {CONCEPT_WORDS}</span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      ) : drawing ? (
        <Drawing photo={p.photoNode} what={whatDrawn} phase={p.phase} />
      ) : shown && failed < 3 ? (
        <BeforeAfter
          key={`${shown.id}:${failed}`}
          before={pictureFile(shown.id, "source")}
          after={pictureFile(shown.id, "after")}
          label={shown.mode === "stage" ? "AI concept · virtually staged" : "AI concept"}
          beforeLabel={BEFORE_WORD[shown.photo ?? "own"]}
          reveal={p.fresh.includes(shown.id)}
          onRevealed={() => p.onRevealed(shown.id)}
          onError={() => p.onPictureError(shown.id)}
        />
      ) : (
        p.photoNode
      )}

      {shown && failed >= 3 && !comparing && !drawing && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-ink-900" role="status" data-picture-unloaded>
          <span className="min-w-0 flex-1 basis-56">This picture is kept, but it could not be loaded just now.</span>
          <button type="button" onClick={() => p.onReload(shown.id)} className="font-bold text-ink-950 underline" data-picture-reload>
            Load it again
          </button>
        </p>
      )}
      {shown && failed < 3 && !comparing && !drawing && (
        <p className="text-xs text-ink-500" data-picture-about>
          {shown.mode === "stage" ? "Staged, nothing renovated. Say it is virtually staged wherever you use it." : <>Shows: {shown.work}.</>}
          {stale && (
            <span className="text-thin" data-picture-stale>
              {" "}
              Drawn for an earlier choice of work.
            </span>
          )}
          {/* On paper there is no "About these pictures" to open: each picture says what it is. */}
          <span className="hidden print:inline" data-picture-concept-words>
            {" "}
            {CONCEPT_WORDS}
          </span>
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
            <span className="font-normal text-ink-700">: {LOOK_MEANS[look.id]}.</span>
          </p>
          <p className="mt-0.5 text-xs text-ink-700" data-look-work>
            {workWords(look.work)}
          </p>
          <div className="mt-2.5">
            {look.figures ? (
              <LookFiguresRow look={look} demo={p.demo} untested={p.untested} />
            ) : p.noFigures === "needs-resale" ? (
              <p className="text-xs text-ink-700" data-look-needs-resale>
                What this look costs and leaves you shows once you enter your resale value above.
              </p>
            ) : (
              <p className="text-xs text-ink-500">This result&apos;s plan cannot be changed in Deal Studio, so this look is a picture only.</p>
            )}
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
            <button type="button" onClick={() => p.onDraw(tab)} disabled={frozen} className="btn-primary text-sm" data-picture-make={staging ? "stage" : "renovate"} data-picture-draw={tab}>
              <Icon name="sparkle" className="h-4 w-4" />
              {staging ? "Stage this room" : stale ? "Draw it for this plan" : "Draw this look"}
            </button>
          )}
          {/* "Now": the first step to a picture is here too, the look the plan has (or the room's first look). */}
          {tab === "now" && first && (firstRef || (enabled && canSend)) && (
            <button
              type="button"
              onClick={() => (firstRef ? p.onTab(first.id) : p.onDraw(first.id))}
              disabled={!firstRef && frozen}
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
          {willDraw && !usedUp && !p.blocked && (
            <span className="text-xs text-ink-500" data-picture-uses>
              Uses 1 picture
            </span>
          )}
          {canCompare && (tab === "cosmetic" || tab === "full") && (
            <button type="button" aria-pressed={comparing} onClick={() => setCompare((c) => !c)} className="btn-secondary text-sm" data-look-compare-toggle>
              <Icon name="layers" className="h-4 w-4" />
              {comparing ? "One look at a time" : "Compare looks"}
            </button>
          )}
          {shown && failed < 3 && !comparing && !drawing && (
            <a href={`${pictureFile(shown.id, "after")}?download=1`} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-950 underline" data-picture-download>
              <Icon name="download" className="h-3.5 w-3.5" />
              Download
            </a>
          )}
          {enabled && canSend && <AllowanceCounter allowance={kit.allowance} kind={staging ? "stage" : "picture"} />}
          {/* Wherever a picture can be made or one is kept, what it is can be read: also when pictures are switched off here. */}
          {kit && (enabled || hasPictures) && <AboutPictures allowance={kit.allowance} photoFrom={p.photo ? p.photo.from : (pics.stored?.photo ?? null)} />}
        </div>
        {note && (
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-ink-900" role="alert" data-picture-error>
            <Icon name="alert" className="h-3.5 w-3.5 translate-y-0.5 text-thin" strokeWidth={2} />
            <span className="min-w-0 flex-1 basis-56">{note.message}</span>
            {note.again && !p.blocked && (
              <span className="inline-flex items-baseline gap-2">
                {/* Looking for a picture whose answer was lost costs nothing: it stays on with none of the month left. */}
                <button type="button" onClick={p.onRetry} disabled={p.busy !== null || p.held || (usedUp && !note.lost)} className="font-bold text-ink-950 underline disabled:opacity-50" data-picture-retry>
                  {note.lost && usedUp ? "Look for it" : "Try again"}
                </button>
                {!usedUp && (
                  <span className="text-ink-500" data-picture-retry-uses>
                    {note.lost ? "Uses 1 picture only if it is not there" : "Uses 1 picture"}
                  </span>
                )}
              </span>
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
