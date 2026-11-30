"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { CategoryKey, PlanItem, RenovationPlan, ScopeOption } from "@/lib/engine/renovation";
import { choiceKeys } from "@/lib/engine/advisor";
import { areaKind, conditionWords, isOutside, ownLines, orderRooms, photoSlots, roomLines, roomSlots, SHARED_LINE, type PhotoSlot, type RoomKind } from "@/lib/engine/rooms";
import type { PhotoFrom, PhotoSource } from "@/lib/pictures/listing-photo";
import { lookInPlan, roomLooks, type LooksAdvisor, type RoomLook } from "@/lib/pictures/looks";
import { createHouseRun, houseList, runSummary, type HouseList, type HouseRun, type HouseRunState, type JobResult } from "@/lib/pictures/house-run";
import { findLost, lookNext } from "@/lib/pictures/look-for";
import type { PictureAllowance } from "@/lib/usage/pictures";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import { dealStanding, toneOf } from "@/lib/engine/deal-line";
import { Marks, OPTION_WORD } from "./advisor";
import type { Studio } from "./studio";
import { needsResale, onOwnResale } from "@/lib/engine/own-resale";
import { resaleIsEstimate } from "./resale";
import type { PhotosUsed } from "./result-view";
import { housePictureKey, picturesLeft, roomPics, tilePicture, type RoomPics } from "@/lib/pictures/room-pics";
import { RoomPicture, attachToDeal, pictureFile, pictureKept, recentPictures, requestPicture, type BusyPhase, type LookTab, type PictureKit, type PictureNote } from "./room-pictures";

type Room = PhotoAssessment["rooms"][number];

const KIND_WORD: Record<RoomKind, string> = {
  exterior: "Outside",
  kitchen: "Kitchen",
  bathroom: "Bathroom",
  living: "Living room",
  dining: "Dining",
  bedroom: "Bedroom",
  basement: "Basement",
  garage: "Garage",
  laundry: "Laundry",
  entry: "Entry, hall and stairs",
  office: "Office or den",
  yard: "Yard and garden",
  deck: "Deck, patio or porch",
  path: "Driveway and walks",
  outbuilding: "Shed or outbuilding",
  other: "Area",
};

/** One photo a room view can show: its address, whose it is, and the other rooms the reading tied it to (null: none). */
type RoomPhoto = { url: string; from: PhotoFrom; key: string; with: string[] | null; added?: boolean };

const CAPTION: Record<PhotoFrom, (count: number) => string> = {
  own: (n) => `Your photo${n === 1 ? "" : "s"} · as it is`,
  listing: () => "From the listing",
  link: () => "From a photo link you gave",
};
const ALT_WHOSE: Record<PhotoFrom, string> = { own: "Your photo", listing: "The listing's photo", link: "The photo at your link" };

/**
 * The room's photo, with thumbnails when there are more: the person's own, the listing's (shown through RenoFlip's own
 * address, lib/api/listing-photo.ts), or one they added here. `quiet`: what to say when there is none to show.
 */
function RoomPhotos({ room, list, at, setAt, quiet, onBroken, onLoaded }: { room: Room; list: RoomPhoto[]; at: number; setAt(i: number): void; quiet: string; onBroken(url: string): void; onLoaded(url: string, img: HTMLImageElement): void }) {
  const current = list[Math.min(at, list.length - 1)];
  // A photo that loaded or failed before the page's script ran (a saved deal's page arrives with it) never calls
  // onLoad or onError: it is looked at once the script runs.
  const img = useRef<HTMLImageElement>(null);
  const url = current?.url;
  useEffect(() => {
    const i = img.current;
    if (!url || !i || !i.complete) return;
    if (i.naturalWidth === 0) onBroken(url);
    else onLoaded(url, i);
  }, [url, onBroken, onLoaded]);
  if (!current) {
    return (
      <div className="relative flex min-h-[260px] flex-col justify-end overflow-hidden rounded-[12px] bg-gradient-to-br from-[#f3f1ec] via-[#e6e3dc] to-[#d7d3ca] p-5" data-room-photos="none">
        <Icon name="home" className="absolute -right-6 -top-4 h-48 w-48 text-white/55" strokeWidth={1} />
        <p className="relative max-w-sm text-sm leading-relaxed text-ink-700">{quiet}</p>
      </div>
    );
  }
  const sameKind = list.filter((p) => p.from === current.from && !p.with).length;
  const caption = current.added
    ? "Your photo · added here"
    : current.with
      ? `A photo the reading tied to ${[room.label, ...current.with].join(" and ")}${current.from === "own" ? "" : current.from === "listing" ? " · from the listing" : " · from your link"}`
      : CAPTION[current.from](sameKind);
  const alt = current.with ? `${ALT_WHOSE[current.from]} the reading tied to ${[room.label, ...current.with].join(" and ")}` : `${ALT_WHOSE[current.from]} of the ${room.label.toLowerCase()}`;
  return (
    <div className="relative min-h-[260px] overflow-hidden rounded-[12px] bg-ink-100" data-room-photos={current.added ? "added" : current.with ? "shared" : current.from} data-room-photo-count={list.length}>
      {/* One element per photo: a picture is drawn from the element that shows its photo, never one that moved on. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={current.url} ref={img} src={current.url} alt={alt} onLoad={(e) => onLoaded(current.url, e.currentTarget)} onError={() => onBroken(current.url)} className="absolute inset-0 h-full w-full object-cover" data-room-photo />
      <span className="absolute left-3 top-3 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-md bg-white/95 px-2.5 py-1.5 text-xs font-bold text-ink-900" data-room-photo-caption>
        <Icon name="camera" className="h-4 w-4 shrink-0" />
        {caption}
      </span>
      {list.length > 1 && (
        <div className="absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] gap-2 overflow-x-auto print:hidden">
          {list.map((p, i) => (
            <button key={p.url} type="button" onClick={() => setAt(i)} aria-label={`Show photo ${i + 1} of this room`} aria-pressed={i === at} className={`h-11 w-14 shrink-0 overflow-hidden rounded-md border-2 ${i === at ? "border-white" : "border-transparent opacity-80"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * "Add your own photo of this room": a photo from this device, shown in the room and used for its pictures instead of
 * the one there (it stays in this browser until a picture is made from it, which keeps it with that picture).
 */
function AddRoomPhoto({ label, onPick, onClear, disabled }: { label: string; onPick(file: File): void; onClear: (() => void) | null; disabled: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs print:hidden">
      <label className={`font-semibold text-ink-950 underline ${disabled ? "pointer-events-none opacity-50" : "cursor-pointer"}`} data-room-add-photo>
        {label}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={disabled}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && f.type.startsWith("image/")) onPick(f);
            e.target.value = "";
          }}
          data-room-add-photo-input
        />
      </label>
      {onClear && (
        <button type="button" onClick={onClear} disabled={disabled} className="font-semibold text-ink-950 underline disabled:opacity-50" data-room-add-photo-clear>
          Use the photo from the analysis again
        </button>
      )}
    </span>
  );
}

/**
 * The photos a room view can show, and what it says when it has none: the room's photos as the analysis read them
 * (lib/engine/rooms.ts roomSlots), or a photo the person added here. The room's own photos first; a photo the reading
 * also tied to other rooms is shown only when the room has none of its own, and then captioned with every room it was
 * tied to — never as this room's photo.
 */
function photosOf(room: Room, others: Room[], slots: PhotoSlot[], matched: boolean, sourced: boolean, savedDeal: boolean, added: { url: string; key: string } | null, broken: string[]): { list: RoomPhoto[]; quiet: string } {
  const match = roomSlots(room.photoIndexes, matched ? slots : [], others);
  const ok = (url: string) => !broken.includes(url);
  const own = match.shown.filter((s) => ok(s.url)).map((s): RoomPhoto => ({ ...s, with: null }));
  const sharedOnes = match.shared.filter((s) => ok(s.slot.url)).map((s): RoomPhoto => ({ ...s.slot, with: s.with }));
  const list: RoomPhoto[] = added ? [{ url: added.url, from: "own", key: added.key, with: null, added: true }] : own.length > 0 ? own : sharedOnes;
  const lostListing = match.shown.length + match.shared.length > 0 && list.length === 0;
  const listingHidden = match.hidden.listing;
  const quiet = !matched
    ? "Not every photo you added was read, so which of your photos show this room cannot be matched; they are all in the analysis above."
    : lostListing
      ? "The listing's photo of this room could not be loaded just now: the listing's site may have taken it down."
      : match.hidden.own > 0 && savedDeal
        ? "Your own photos are not kept with a saved deal, so this room is described from what was read in them when it was analyzed."
        : listingHidden > 0 && savedDeal && !sourced
          ? "This deal was saved before RenoFlip kept where its photos came from, so this room is described from what was read in them."
          : listingHidden > 0
            ? `This room was read from ${listingHidden} photo${listingHidden === 1 ? "" : "s"} at the listing that cannot be shown here.`
            : match.hidden.own > 0
              ? "Your photo of this room is not on this screen."
              : "None of the photos read showed this room clearly.";
  return { list, quiet };
}

/** A line of the plan as a room view shows it: the same line as under "Make the plan yours", changed in one place. */
function RoomLine({ item, studio, chooseable, demo, untested }: { item: PlanItem; studio: Studio; chooseable: boolean; demo: boolean; untested: boolean }) {
  const a = studio.advisor;
  const option: ScopeOption = item.action === "refresh" || item.action === "replace" ? item.action : "skip";
  const cost = a ? a.now.cost.lines.find((l) => l.key === item.key) : null;
  const used = cost ? cost.used : item.action === "refresh" || item.action === "replace" || item.action === "required" ? item.costLikely : 0;
  const shared = SHARED_LINE[item.key];
  // No sold prices: nothing says what a line adds, and "the block" has nothing behind it.
  const own = onOwnResale(studio.shown.deal);
  const status = item.action === "required" ? "Required: a system stays in the plan" : item.action === "inspect" ? (item.costLikely > 0 ? "Not in the photos · budgeted until seen" : "Not in the photos · check on site") : null;
  return (
    <li className="space-y-2 py-3" data-room-line={item.key} data-room-line-option={chooseable ? option : item.action}>
      <div className="min-w-0">
        <p className="font-semibold text-ink-950">{item.label}</p>
        <p className="mt-0.5 text-xs text-ink-500">
          {status ?? (item.need === "none" ? (own ? "Nothing to do in the photos" : "At par for the block") : item.need === "replace" ? "Needs a full replace" : "Needs a refresh")}
          {shared ? ` · ${shared}: changing it here changes it everywhere` : ""}
        </p>
        {item.valueAdded > 0 && !own && (
          <p className="mt-1 text-xs text-ink-700">
            Adds about <span className="tabular font-semibold text-ink-950">{money(item.valueAdded)}</span> to the resale
            <Marks demo={demo} untested={untested} estimate={!demo} />
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {chooseable && a ? (
          <div className="inline-flex rounded-lg border border-ink-200 bg-[#f7f8f6] p-0.5" role="group" aria-label={`${item.label}: what to do`}>
            {(["skip", "refresh", "replace"] as ScopeOption[]).map((o) => (
              <button key={o} type="button" aria-pressed={option === o} onClick={() => a.setOption(item.key, o)} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${option === o ? "bg-ink-950 text-white" : "text-ink-700 hover:bg-white"}`} data-room-line-set={o}>
                {OPTION_WORD[o]}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-md bg-ink-100 px-2 py-1 text-xs font-semibold text-ink-700" data-room-line-fixed>
            {item.action === "required" ? "Required" : item.action === "inspect" ? "Budgeted" : OPTION_WORD[option]}
          </span>
        )}
        <span className="tabular text-sm font-bold text-ink-950" data-room-line-cost>
          {used > 0 ? money(used) : "No cost"}
        </span>
      </div>
    </li>
  );
}

/** One room as the views, the tiles and the whole-house run all see it. */
interface RoomModel {
  /** Names the room on this screen (two rooms may share a label). */
  id: string;
  room: Room;
  items: PlanItem[];
  looks: RoomLook[];
  planLook: RoomLook | null;
  photos: RoomPhoto[];
  /** The photo on show. */
  photo: RoomPhoto | null;
  quiet: string;
  pics: RoomPics;
  /** Names the photo a picture would be drawn from: the one on show, else the one kept with the room's latest picture. */
  photoKey: string | null;
}

/** A photo this screen learned cannot be drawn from, and the words it was told. */
interface Blocked {
  photoKey: string | null;
  why: "refused" | "photo";
  message: string;
}

const and = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Why rooms are left out of a whole-house run, in a sentence for each reason. */
function skipSentences(list: HouseList): { why: string; text: string }[] {
  const names = (why: string) => list.skip.filter((s) => s.why === why).map((s) => s.room.label);
  const out: { why: string; text: string }[] = [];
  const month = names("month");
  if (month.length) out.push({ why: "month", text: `Left out, because your month has ${list.left === 1 ? "1 picture" : `${list.left ?? 0} pictures`} left: ${month.join(", ")}.` });
  const drawn = names("drawn");
  if (drawn.length) out.push({ why: "drawn", text: `Already drawn for this plan: ${drawn.join(", ")}.` });
  const drawing = names("drawing");
  if (drawing.length) out.push({ why: "drawing", text: `Being drawn now: ${drawing.join(", ")}.` });
  // Rooms that are one picture with a room in the list: said with that room.
  const twins = new Map<string, string[]>();
  for (const s of list.skip) if (s.why === "same" && s.as) twins.set(s.as, [...(twins.get(s.as) ?? []), s.room.label]);
  for (const [as, rooms] of twins) out.push({ why: "same", text: `${and(rooms)} ${rooms.length === 1 ? "is" : "are"} on the same photo with the same work as ${as}: one picture shows ${rooms.length === 1 ? "both" : "them all"}.` });
  const refused = names("refused");
  if (refused.length) out.push({ why: "refused", text: `The picture service would not draw the photo of ${and(refused)}, so it is not asked again; add another photo there to picture it.` });
  const unreadable = names("photo");
  if (unreadable.length) out.push({ why: "photo", text: `The photo of ${and(unreadable)} could not be read; add another photo there to picture it.` });
  const noPhoto = names("no-photo");
  if (noPhoto.length) out.push({ why: "no-photo", text: `No photo here to draw from: ${noPhoto.join(", ")}.` });
  const noWork = names("no-work");
  if (noWork.length) out.push({ why: "no-work", text: `No work in the plan that a picture could show: ${noWork.join(", ")}.` });
  return out;
}

/** What a whole-house run would draw, shown before anything is spent; the person says yes once. */
function HouseConfirm({ list, busy, onGo, onClose }: { list: HouseList; busy: boolean; onGo(): void; onClose(): void }) {
  const head = useRef<HTMLParagraphElement>(null);
  useEffect(() => head.current?.focus(), []);
  const n = list.uses;
  const k = list.look.length;
  const why = skipSentences(list);
  return (
    <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4 text-sm print:hidden" role="group" aria-label="Picture the whole house" data-house-confirm>
      <p ref={head} tabIndex={-1} className="font-bold text-ink-950 outline-none">
        {n > 0 ? `Draw ${n} picture${n === 1 ? "" : "s"}?` : k > 0 ? (k === 1 ? "Look for the picture?" : `Look for ${k} pictures?`) : "Nothing to draw right now"}
      </p>
      {k > 0 && (
        <p className="mt-1 text-ink-900" data-house-look>
          First it looks for {k === 1 ? "the picture" : "the pictures"} whose answer was lost, and does not draw {k === 1 ? "it" : "them"} again: {list.look.map((r) => r.label).join(", ")}. Looking uses none of your month.
        </p>
      )}
      {n > 0 && (
        <>
          <p className="mt-1 text-ink-700">One for each room that needs work, at the level your plan has it:</p>
          <ul className="mt-2 flex flex-wrap gap-2" data-house-list>
            {list.draw.map((r) => (
              <li key={r.id} className="rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs" data-house-list-room={r.label}>
                <span className="font-bold text-ink-950">{r.label}</span> <span className="text-ink-700">· {r.level}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-ink-900" data-house-uses>
            {list.left === null ? `Uses ${n} of this month's renovation pictures.` : `Uses ${n} of your ${list.left} renovation picture${list.left === 1 ? "" : "s"} left this month.`}
          </p>
        </>
      )}
      {why.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-ink-700" data-house-skips>
          {why.map((g, i) => (
            <li key={`${g.why}-${i}`} data-house-skip={g.why}>
              {g.text}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(n > 0 || k > 0) && (
          <button type="button" onClick={onGo} disabled={busy} className="btn-primary text-sm" data-house-go>
            <Icon name="sparkle" className="h-4 w-4" />
            {n > 0 ? `Draw ${n} picture${n === 1 ? "" : "s"}` : k === 1 ? "Look for it" : "Look for them"}
          </button>
        )}
        <button type="button" onClick={onClose} className="btn-secondary text-sm" data-house-cancel>
          {n > 0 || k > 0 ? "Not now" : "Close"}
        </button>
        {busy && (n > 0 || k > 0) && (
          <span className="text-xs text-ink-700" data-house-wait>
            A picture is being drawn in a room: this can start when it is done.
          </span>
        )}
      </div>
    </div>
  );
}

/** The whole-house run as it goes, and what it came to: what was drawn, what was not and why. */
function HouseProgress({ run, saved, busy, onStop, onRest, onClose }: { run: HouseRunState; saved: boolean; busy: boolean; onStop(): void; onRest(): void; onClose(): void }) {
  const head = useRef<HTMLParagraphElement>(null);
  useEffect(() => head.current?.focus(), []);
  const sum = runSummary(run);
  const failed = run.jobs.filter((j) => j.state === "failed" && !j.look);
  const notFound = run.jobs.filter((j) => j.state === "failed" && j.look);
  const drewWords = sum.of === 0 ? "" : sum.drawn === sum.of ? `Drew ${sum.of === 1 ? "the picture" : `all ${sum.of} pictures`}.` : `Drew ${sum.drawn} of ${sum.of} pictures.`;
  const foundWords = sum.looked === 0 ? "" : sum.found === sum.looked ? (sum.looked === 1 ? "Found the picture whose answer was lost." : `Found the ${sum.looked} pictures whose answers were lost.`) : `Found ${sum.found} of the ${sum.looked} pictures whose answers were lost.`;
  const notStarted = run.jobs.filter((j) => j.state === "not-started");
  return (
    <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4 text-sm print:hidden" role="status" aria-live="polite" data-house-progress data-house-running={run.running ? "" : undefined}>
      {run.running ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p ref={head} tabIndex={-1} className="font-bold text-ink-950 outline-none">
              {sum.of > 0 ? `Drawing the house: ${sum.drawn} of ${sum.of} drawn` : "Looking for the picture from the earlier try…"}
            </p>
            <p className="mt-0.5 text-xs text-ink-700" data-house-leaving>
              Leaving this page stops the run. {saved ? "The pictures already drawn stay with the deal." : "Save the deal to keep the pictures already drawn: an unsaved result's pictures cannot be opened again once you leave."}
            </p>
          </div>
          <button type="button" onClick={onStop} className="btn-secondary text-sm" data-house-stop>
            Stop after these
          </button>
        </div>
      ) : (
        <div data-house-summary>
          <p ref={head} tabIndex={-1} className="font-bold text-ink-950 outline-none">
            {[drewWords, foundWords].filter(Boolean).join(" ")}
          </p>
          {notFound.map((j) => (
            <p key={j.id} className="mt-1 text-ink-900" data-house-not-found={j.label}>
              <span className="font-semibold">{j.label}</span>: {j.note}
            </p>
          ))}
          {failed.map((j) => (
            <p key={j.id} className="mt-1 text-ink-900" data-house-failed={j.label}>
              <span className="font-semibold">{j.label}</span> was not drawn: {j.note}
            </p>
          ))}
          {notStarted.length > 0 && (
            <p className="mt-1 text-ink-700" data-house-not-started>
              Not started: {notStarted.map((j) => j.label).join(", ")}.{run.stopped === "by-person" ? " You stopped the run." : ""}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {sum.notDrawn.length > 0 && (
              <button type="button" onClick={onRest} disabled={busy} className="btn-secondary text-sm" data-house-rest>
                Draw the rest
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-secondary text-sm" data-house-close>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A room that is not on show reveals nothing: its new picture sweeps when the room is opened. */
const NONE_FRESH: string[] = [];

const RUN_WORD = { waiting: "Waiting", drawing: "Drawing…", done: "Drawn", failed: "Not drawn", "not-started": "Not started" } as const;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A small copy of a photo this screen has already loaded, for the room's tile: nothing is fetched for it. */
function thumbOf(img: HTMLImageElement): string | null {
  try {
    const w = 336;
    const h = 152;
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const sw = w / scale;
    const sh = h / scale;
    canvas.getContext("2d")!.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

/**
 * "See the renovation", room by room (the owner's design: Front / sides / Backyard / Kitchen…). A strip of tiles, one
 * per room the photo reading named (its before and after when a picture is drawn, its condition, the level the plan
 * has it at); then the room on show: its picture viewer with the looks it could have (components/report/
 * room-pictures.tsx), what needs work and what to keep, and the plan's lines for it — the same lines as under "Make
 * the plan yours" (one state: choosing here chooses there). "Picture the whole house" draws every room that needs
 * work at the plan's level, after saying what it will draw and use, and asking once.
 *
 * Money rules kept here: nothing is drawn without a click; the whole-house run stops when these views go (the page is
 * left, another analysis replaces the result), so no picture is drawn, and counted, for a screen nobody is looking at;
 * a run does not start while a picture is being drawn in a room; a photo the picture service refused is not offered
 * again; a request whose answer never arrived is looked for before it is drawn a second time; and a picture whose
 * image merely failed to load is never called gone or offered to be drawn again.
 */
export function RoomViews({ assessment, previews, photosUsed, photoSources, studio, plan, demo, untested, savedDeal, pictures }: { assessment: PhotoAssessment; previews: string[]; photosUsed?: PhotosUsed | null; photoSources?: PhotoSource[]; studio: Studio; plan?: RenovationPlan | null; demo: boolean; untested: boolean; savedDeal: boolean; pictures?: PictureKit }) {
  // Each area by its kind, told from its name where the reading said "other" (a reading before 2026-11-30 had no kind for
  // a yard, a deck or a path): a yard shows the yard's line, never the house's floors and paint (lib/engine/rooms.ts).
  const rooms = orderRooms((assessment.rooms as Room[]).map((r) => ({ ...r, room: areaKind(r.room, r.label) })));
  const [at, setAt] = useState(0);
  // Each room's own screen state, by its place in the list: the photo on show, a photo the person added there (this
  // browser's link to it, and the name its pictures keep for it), the look on show, what is being drawn, what went wrong.
  const [photoAt, setPhotoAt] = useState<Record<string, number>>({});
  const [added, setAdded] = useState<Record<string, { url: string; key: string } | undefined>>({});
  const [broken, setBroken] = useState<string[]>([]);
  const [tabs, setTabs] = useState<Record<string, LookTab>>({});
  const [drawing, setDrawing] = useState<Record<string, LookTab | undefined>>({});
  const [notes, setNotes] = useState<Record<string, PictureNote | undefined>>({});
  // Photos that cannot be drawn from, as this screen learned (the picture service refused one; one could not be read).
  const [blocked, setBlocked] = useState<Record<string, Blocked | undefined>>({});
  // Pictures whose files are no longer kept (the server said so), and the rooms that had one.
  const [gone, setGone] = useState<string[]>([]);
  const [lost, setLost] = useState<Record<string, boolean>>({});
  // Pictures whose image failed to load though they are kept (or nobody could say): how many times.
  const [unloaded, setUnloaded] = useState<Record<string, number>>({});
  const asking = useRef(new Set<string>());
  // Pictures just drawn and not yet looked at (each is revealed with a sweep, once).
  const [fresh, setFresh] = useState<string[]>([]);
  // Small copies of the photos this screen has loaded, for the tiles, and the loaded photos themselves, to draw from.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const loaded = useRef(new Map<string, HTMLImageElement>());
  // The whole-house run: its question, then its progress and what it came to.
  const [house, setHouse] = useState<"closed" | "confirm" | "run">("closed");
  const [run, setRun] = useState<HouseRunState>({ running: false, jobs: [], stopped: null });
  const runRooms = useRef<Map<string, RoomModel>>(new Map());
  const houseButton = useRef<HTMLButtonElement>(null);

  // The kit as the latest render has it, for work that outlives a render (a run of several pictures): the deal a
  // picture is added to may have changed since it began (the result was saved).
  const kitNow = useRef<PictureKit | null>(pictures ?? null);
  useEffect(() => {
    kitNow.current = pictures ?? null;
  });
  // Added photos are this browser's own links, let go when the views go.
  const links = useRef<string[]>([]);
  useEffect(() => {
    const list = links.current;
    return () => {
      for (const url of list) URL.revokeObjectURL(url);
    };
  }, []);
  const onBroken = useCallback((url: string) => setBroken((b) => (b.includes(url) ? b : [...b, url])), []);
  const onLoaded = useCallback((url: string, img: HTMLImageElement) => {
    loaded.current.set(url, img);
    setThumbs((t) => {
      if (t[url]) return t;
      const thumb = thumbOf(img);
      return thumb ? { ...t, [url]: thumb } : t;
    });
  }, []);

  // What each busy room is doing: drawing, or looking for (and waiting for) a picture whose answer was lost.
  const [phase, setPhase] = useState<Record<string, BusyPhase | undefined>>({});
  // When each room's lost request was sent, for the whole-house run's look (lib/pictures/look-for.ts).
  const lostAt = useRef<Record<string, string>>({});
  // Pictures the deal holds (or this screen has added to it), and those being added now.
  const inDeal = useRef<Set<string> | null>(null);
  const adding = useRef(new Set<string>());

  /**
   * Ask for one picture of a room (a look, or staged), and bring the room's screen state up to date with what came of
   * it. `look`: the last try's answer never arrived (it was sent at `since`), so the person's pictures of this result
   * are read first; if the picture is there it is shown, and while any of the person's pictures is being drawn this
   * waits (up to the longest a picture can take, lib/pictures/look-for.ts): nothing is drawn, or counted, a second
   * time. "first": then, if it is not there and nothing is being drawn, it is drawn — unless the button said there was
   * nothing left to draw with, in which case it says what drawing would use instead. "only" (the whole-house run): it
   * is never drawn here.
   */
  const draw = useCallback(async (m: RoomModel, tab: LookTab, look: false | "first" | "only" = false, since: string | null = null): Promise<JobResult> => {
    const kitAt = kitNow.current;
    const chosen = tab === "stage" ? null : (m.looks.find((l) => l.id === tab) ?? null);
    if (!kitAt || (tab !== "stage" && !chosen)) return { ok: false, message: "Your plan does no work this room's photo would show." };
    const mode = tab === "stage" ? "stage" : "renovate";
    const kind = mode === "stage" ? "stage" : "picture";
    // What the screen said was left when this was pressed ("Look for it" when none).
    const leftAtPress = picturesLeft(kitAt.allowance, kind);
    // The look being drawn is the one on show: its wait, its picture or what went wrong are seen where they belong.
    setTabs((t) => ({ ...t, [m.id]: tab }));
    setDrawing((d) => ({ ...d, [m.id]: tab }));
    setPhase((x) => ({ ...x, [m.id]: look ? "looking" : "drawing" }));
    setNotes((n) => ({ ...n, [m.id]: undefined }));
    const settle = () => {
      setDrawing((d) => ({ ...d, [m.id]: undefined }));
      setPhase((x) => ({ ...x, [m.id]: undefined }));
    };
    const fail = (message: string, again: boolean, lost: boolean, goOn = false, sentAt?: string | null): JobResult => {
      settle();
      if (lost && sentAt) lostAt.current[m.id] = sentAt;
      setNotes((n) => ({ ...n, [m.id]: { tab, message, again, lost, ...(lost && sentAt ? { sentAt } : {}) } }));
      return { ok: false, message, goOn };
    };
    const done = (pictureId: string) => {
      setFresh((f) => [...f, pictureId]);
      setLost((l) => ({ ...l, [m.id]: false }));
      delete lostAt.current[m.id];
      settle();
    };
    if (look) {
      const want = { room: m.room.label, kind: m.room.room, mode, signature: chosen ? chosen.signature : "stage", photoKey: m.photoKey, result: kitAt.resultId ?? null } as const;
      const started = Date.now();
      let fresh: PictureAllowance | null = null;
      for (;;) {
        const recent = await recentPictures([m.room.label], m.photoKey ? [m.photoKey] : [], kitAt.resultId ?? null, since);
        if (!recent) return fail("Still no answer from RenoFlip, so nothing was drawn this time. The earlier try may have been drawn and counted; try again when you are back online.", true, true, false, since);
        if (recent.allowance) {
          fresh = recent.allowance;
          kitAt.setAllowance(recent.allowance);
        }
        const there = findLost(recent.pictures, want);
        const next = lookNext(!!there, recent.drawing, Date.now() - started);
        if (there && next === "found") {
          if (!(kitNow.current ?? kitAt).list.some((r) => r.id === there.id)) kitAt.add(there);
          done(there.id);
          return { ok: true };
        }
        if (next === "not-there") break;
        if (next === "gave-up") return fail("It is not there yet, a minute on. It may still have been drawn and counted; look for it again in a while.", true, true, true, since);
        setPhase((x) => ({ ...x, [m.id]: "waiting" }));
        await wait(4000);
      }
      if (look === "only") return fail("It was not there: the earlier try was not drawn.", true, false, true);
      const left = picturesLeft(fresh, kind);
      if (left === 0) return fail(`It was not there: the earlier try was not drawn. Your month has no ${mode === "stage" ? "staged " : ""}pictures left to draw it with.`, false, false);
      // The button said "Look for it" (none left on this screen), but the month has some after all: drawing is not done
      // without saying what it uses.
      if (leftAtPress === 0) return fail(`It was not there: the earlier try was not drawn. Your month has ${left === null ? "pictures" : left === 1 ? "1 picture" : `${left} pictures`} left after all, and drawing it uses 1.`, true, false);
      setPhase((x) => ({ ...x, [m.id]: "drawing" }));
    }
    const sentAt = new Date().toISOString();
    const out = await requestPicture(kitAt, { room: m.room.label, kind: m.room.room, mode, lines: chosen ? chosen.lines : [], photo: m.photo ? { ...m.photo, element: loaded.current.get(m.photo.url) ?? null } : null, stored: m.pics.stored });
    if (out.ok) {
      // Kept with the saved deal as it was made: nothing to add afterwards (the effect below adds any other).
      if (out.attached) inDeal.current?.add(out.picture.id);
      done(out.picture.id);
      return { ok: true };
    }
    if (out.why) setBlocked((b) => ({ ...b, [m.id]: { photoKey: m.photoKey, why: out.why!, message: out.message } }));
    return fail(out.message, out.again, out.lost, false, sentAt);
  }, []);

  // A picture on this screen that the saved deal does not hold yet is added to it: one that landed before the save
  // was answered (the save took the pictures there were when it was pressed, `inDeal`), or after. Each is tried twice;
  // one that still could not be added is said, with a way to add it. A picture of another result is never added.
  const [unadded, setUnadded] = useState<string[]>([]);
  const [addRound, setAddRound] = useState(0);
  const dealId = pictures?.dealId ?? null;
  const pictureList = pictures?.list;
  const savedWith = pictures?.inDeal;
  const resultId = pictures?.resultId ?? null;
  useEffect(() => {
    // What the deal holds when these views open: a saved deal's own pictures; and what the save of this result took.
    if (inDeal.current === null) inDeal.current = new Set(dealId ? (pictureList ?? []).map((r) => r.id) : []);
    const held = inDeal.current;
    for (const id of savedWith ?? []) held.add(id);
    if (!dealId || !pictureList) return;
    for (const r of pictureList) {
      if (held.has(r.id) || adding.current.has(r.id)) continue;
      if (r.result && resultId && r.result !== resultId) continue;
      adding.current.add(r.id);
      void (async () => {
        const ok = (await attachToDeal(r.id, dealId)) || (await attachToDeal(r.id, dealId));
        adding.current.delete(r.id);
        if (ok) held.add(r.id);
        setUnadded((u) => (ok ? u.filter((x) => x !== r.id) : u.includes(r.id) ? u : [...u, r.id]));
      })();
    }
  }, [dealId, pictureList, savedWith, resultId, addRound]);

  // The whole-house run. It lives as long as these views do, and stops with them: a run must not go on drawing (and
  // counting) pictures for a result that is no longer on the screen.
  const runner = useRef<HouseRun | null>(null);
  useEffect(() => {
    const made = createHouseRun({
      draw: (r) => {
        const m = runRooms.current.get(r.id);
        // A room whose last answer was lost is looked for, never drawn, by the run.
        return m && m.planLook ? draw(m, m.planLook.id, r.look ? "only" : false, r.look ? (lostAt.current[r.id] ?? null) : null) : Promise.resolve({ ok: false as const, message: "Your plan does no work this room's photo would show." });
      },
      onChange: setRun,
    });
    runner.current = made;
    return () => {
      // The views are going (the page is left, or another analysis takes the result's place): nothing more is asked for.
      made.stop();
      runner.current = null;
    };
  }, [draw]);
  // When the question or the progress closes, the keyboard is back on the button that opened it.
  const houseWasOpen = useRef(false);
  useEffect(() => {
    if (house === "closed" && houseWasOpen.current) houseButton.current?.focus();
    houseWasOpen.current = house !== "closed";
  }, [house]);

  const a = studio.advisor;
  const planNow = a ? a.now.plan : (plan ?? null);
  const choosable = a ? choiceKeys(a.base.basis) : [];
  const looksAdvisor: LooksAdvisor | null = a && studio.inputs ? { base: a.base, state: a.state, inputs: studio.inputs, now: a.now, asking: studio.analysed?.purchase } : null;
  // Every photo the reading was sent, as this screen can show it: the person's own (this browser's copies) and the
  // listing's (through RenoFlip's own address, when the server signed them for this person).
  const { slots, matched } = photoSlots(photoSources, previews, photosUsed ? photosUsed.uploaded : null);
  const kit = pictures ?? null;
  const enabled = !!kit && kit.enabled;

  const models: RoomModel[] = rooms.map((r, i) => {
    const id = String(i);
    const items = roomLines(r.room)
      .map((k) => planNow?.items.find((it) => it.key === k))
      .filter((it): it is PlanItem => !!it);
    const looks = roomLooks(r.room, planNow, looksAdvisor);
    const { list, quiet } = photosOf(r, rooms.filter((o) => o !== r), slots, matched, !!photoSources, savedDeal, added[id] ?? null, broken);
    const photo = list[Math.min(photoAt[id] ?? 0, list.length - 1)] ?? null;
    const pics = roomPics(kit?.list ?? [], r.label, r.room, looks, photo ? photo.key : null, gone);
    return { id, room: r, items, looks, planLook: lookInPlan(looks), photos: list, photo, quiet, pics, photoKey: photo ? photo.key : (pics.stored?.photoKey ?? null) };
  });
  /** The photo on show (or kept) is one this screen learned cannot be drawn from. */
  const blockedHere = (m: RoomModel): Blocked | null => {
    const b = blocked[m.id];
    return b && b.photoKey === m.photoKey ? b : null;
  };

  /** A picture's image failed to load: gone only if the server says so; otherwise it is kept, and tried again. */
  const pictureError = (m: RoomModel, pictureId: string) => {
    if (asking.current.has(pictureId)) return;
    asking.current.add(pictureId);
    void pictureKept(pictureId).then((kept) => {
      asking.current.delete(pictureId);
      if (kept === "gone") {
        setGone((g) => (g.includes(pictureId) ? g : [...g, pictureId]));
        setLost((l) => ({ ...l, [m.id]: true }));
      } else {
        setUnloaded((u) => ({ ...u, [pictureId]: (u[pictureId] ?? 0) + 1 }));
      }
    });
  };
  const pick = (m: RoomModel, file: File) => {
    const url = URL.createObjectURL(file);
    links.current.push(url);
    setAdded((x) => ({ ...x, [m.id]: { url, key: `added:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` } }));
    setPhotoAt((x) => ({ ...x, [m.id]: 0 }));
    setNotes((n) => ({ ...n, [m.id]: undefined }));
  };

  // The whole house: every room that needs work, at the plan's level. A picture being drawn in a room right now is
  // neither asked for again nor forgotten in what the month has left.
  const inFlight = Object.values(drawing).filter((t) => t && t !== "stage").length;
  const anyDrawing = Object.values(drawing).some(Boolean);
  const left = picturesLeft(kit?.allowance, "picture");
  const leftForRun = left === null ? null : Math.max(0, left - inFlight);
  const list = houseList(
    models.map((m) => ({
      id: m.id,
      label: m.room.label,
      level: m.planLook ? (m.planLook.id === "plan" ? "as your plan has it" : m.planLook.label.toLowerCase()) : null,
      hasPhoto: !!m.photo || !!m.pics.stored,
      drawn: !!m.planLook && !!m.pics.byLook[m.planLook.id],
      drawing: !!m.planLook && drawing[m.id] === m.planLook.id,
      blocked: blockedHere(m)?.why ?? null,
      lost: !!m.planLook && notes[m.id]?.lost === true && notes[m.id]?.tab === m.planLook.id,
      // One photo with the same work in the same words is one picture (lib/pictures/room-pics.ts shares it between the
      // rooms): a yard and a path (the same line, in words of their own) are two.
      picture: housePictureKey(m.photoKey, m.room.room, m.planLook),
    })),
    leftForRun,
  );
  const startRun = () => {
    if (anyDrawing) return;
    // The rooms as they stand at the question: what was listed is what is drawn, whatever changes on screen meanwhile.
    runRooms.current = new Map(models.map((m) => [m.id, m]));
    if (runner.current?.start([...list.look.map((r) => ({ id: r.id, label: r.label, look: true })), ...list.draw.map((r) => ({ id: r.id, label: r.label }))], leftForRun)) setHouse("run");
  };
  const anyPhoto = models.some((m) => m.photo || m.pics.stored);

  return (
    <div className="mt-5 space-y-4" data-room-views>
      {enabled && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden" data-house-bar>
          <button ref={houseButton} type="button" onClick={() => setHouse("confirm")} disabled={run.running || house === "confirm" || anyDrawing} className="btn-primary text-sm" data-house-draw>
            <Icon name="sparkle" className="h-4 w-4" />
            Picture the whole house
          </button>
          {!anyPhoto && (
            <span className="text-xs text-ink-700" data-house-no-photos>
              No photo of this house is on this screen. Open a room and add your own photo of it to picture it.
            </span>
          )}
        </div>
      )}
      {kit && dealId && unadded.length > 0 && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-ink-900 print:hidden" role="alert" data-pictures-unadded>
          <Icon name="alert" className="h-3.5 w-3.5 translate-y-0.5 text-thin" strokeWidth={2} />
          <span>{unadded.length === 1 ? "1 picture could not be added to the deal." : `${unadded.length} pictures could not be added to the deal.`}</span>
          <button type="button" onClick={() => setAddRound((n) => n + 1)} className="font-bold text-ink-950 underline" data-pictures-add>
            {unadded.length === 1 ? "Add it" : "Add them"}
          </button>
        </p>
      )}
      {enabled && house === "confirm" && <HouseConfirm list={list} busy={anyDrawing} onGo={startRun} onClose={() => setHouse("closed")} />}
      {enabled && house === "run" && <HouseProgress run={run} saved={!!kit.dealId} busy={anyDrawing} onStop={() => runner.current?.stop()} onRest={() => setHouse("confirm")} onClose={() => setHouse("closed")} />}

      <div role="group" aria-label="Rooms" className="-m-1 flex gap-2.5 overflow-x-auto p-1 print:hidden" data-room-strip>
        {models.map((m, i) => {
          const r = m.room;
          const on = i === at;
          const picture = tilePicture(m.pics, m.looks);
          // A picture whose image would not load is still the room's picture; its tile shows the photo meanwhile.
          const shownPic = picture && !unloaded[picture.id] ? picture : null;
          // The run's word for a room is said while the run is going; afterwards the tile is the room's own again.
          const job = house === "run" && run.running ? run.jobs.find((j) => j.id === m.id) : undefined;
          const busy = !!drawing[m.id];
          const level = m.planLook ? (m.planLook.id === "plan" ? "Plan: your own mix" : `Plan: ${m.planLook.label.toLowerCase()}`) : m.looks.length > 0 ? "Plan: no work here" : "No work a picture shows";
          const thumb = m.photo ? (thumbs[m.photo.url] ?? null) : null;
          return (
            <button
              key={`${r.label}-${i}`}
              type="button"
              aria-pressed={on}
              aria-controls={`room-view-${i}`}
              onClick={() => setAt(i)}
              className={`flex w-[10.5rem] shrink-0 flex-col overflow-hidden rounded-[12px] border text-left ${on ? "border-ink-950 ring-1 ring-ink-950" : "border-ink-200 hover:border-ink-400"} bg-white`}
              data-room-tab={r.label}
              data-room-tile-state={job ? job.state : busy ? "drawing" : picture ? "pictured" : m.photo ? "photo" : "none"}
            >
              <span className="relative block h-[4.75rem] w-full overflow-hidden bg-gradient-to-br from-[#f3f1ec] to-[#d7d3ca]">
                {shownPic ? (
                  <span className="flex h-full w-full" data-room-tile-pair>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pictureFile(shownPic.id, "source")} alt="" loading="lazy" onError={() => pictureError(m, shownPic.id)} className="h-full w-1/2 object-cover" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pictureFile(shownPic.id, "after")} alt="" loading="lazy" onError={() => pictureError(m, shownPic.id)} className="h-full w-1/2 border-l-2 border-white object-cover" />
                    <span className="absolute left-1/2 top-1/2 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-950 shadow">
                      <Icon name="arrow" className="h-3 w-3" strokeWidth={2.4} />
                    </span>
                  </span>
                ) : thumb ? (
                  // The room's photo as the room view has already loaded it: no second request for the tile.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumb} alt="" className="h-full w-full object-cover" data-room-tile-photo />
                ) : (
                  <Icon name="home" className="absolute left-1/2 top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 text-white/80" strokeWidth={1.2} />
                )}
                {(job || busy) && (
                  <span className={`absolute inset-x-1.5 bottom-1.5 rounded px-1.5 py-0.5 text-center text-[10px] font-bold ${job?.state === "failed" || job?.state === "not-started" ? "bg-white text-ink-950" : "bg-black/70 text-white"}`} data-room-tile-run>
                    {job ? RUN_WORD[job.state] : phase[m.id] === "drawing" || !phase[m.id] ? "Drawing…" : "Looking…"}
                  </span>
                )}
                {!job && !busy && !picture && m.photo && enabled && m.planLook && <span className="absolute right-1.5 top-1.5 rounded bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-ink-950">Not drawn yet</span>}
              </span>
              <span className={`flex min-w-0 flex-1 flex-col px-3 py-2 ${on ? "bg-ink-950 text-white" : ""}`}>
                <span className="truncate text-sm font-bold">{r.label}</span>
                <span className={`text-[11px] ${on ? "text-[#c3ccd0]" : "text-ink-500"}`}>{conditionWords(r.condition)}</span>
                <span className={`mt-0.5 text-[11px] font-semibold ${on ? "text-white" : "text-ink-700"}`} data-room-tile-level>
                  {level}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {models.map((m, i) => {
        const r = m.room;
        const items = m.items;
        const own = items.filter((it) => ownLines(r.room).includes(it.key));
        const ownShared = own.some((it) => SHARED_LINE[it.key]);
        const ownCost = own.reduce((s, it) => {
          const line = a?.now.cost.lines.find((l) => l.key === it.key);
          return s + (line ? line.used : it.action === "refresh" || it.action === "replace" || it.action === "required" ? it.costLikely : 0);
        }, 0);
        const busy = drawing[m.id] ?? null;
        const tab = tabs[m.id] ?? "now";
        const stuck = blockedHere(m);
        // A photo that cannot be drawn from says why on every look, where the draw button is off; else the room's own note.
        const note: PictureNote | null = stuck ? { tab, message: stuck.message, again: false } : (notes[m.id] ?? null);
        const photoNode = <RoomPhotos room={r} list={m.photos} at={photoAt[m.id] ?? 0} setAt={(n) => setPhotoAt((x) => ({ ...x, [m.id]: n }))} quiet={m.quiet} onBroken={onBroken} onLoaded={onLoaded} />;
        const mine = added[m.id];
        const addLabel = mine ? "Use a different photo of mine" : m.photos.some((p) => p.from !== "own") ? "Use my own photo instead" : m.photos.length > 0 ? "Use another photo of mine" : "Add your own photo of this room";
        return (
          <section key={`${r.label}-${i}`} id={`room-view-${i}`} aria-label={r.label} hidden={i !== at} className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] print:break-inside-avoid" data-room-view={r.label} data-room-kind={r.room}>
            <RoomPicture
              kit={kit}
              room={r.label}
              kind={r.room}
              looks={m.looks}
              pics={m.pics}
              photo={m.photo}
              photoNode={photoNode}
              addPhoto={
                <AddRoomPhoto
                  label={addLabel}
                  onPick={(file) => pick(m, file)}
                  onClear={
                    mine
                      ? () => {
                          setAdded((x) => ({ ...x, [m.id]: undefined }));
                          setPhotoAt((x) => ({ ...x, [m.id]: 0 }));
                        }
                      : null
                  }
                  disabled={busy !== null || run.running}
                />
              }
              tab={tab}
              onTab={(next) => setTabs((t) => ({ ...t, [m.id]: next }))}
              busy={busy}
              phase={phase[m.id] ?? "drawing"}
              held={run.running}
              blocked={stuck ? stuck.why : null}
              note={note}
              lost={!!lost[m.id]}
              fresh={i === at ? fresh : NONE_FRESH}
              onRevealed={(pictureId) => setFresh((f) => (f.includes(pictureId) ? f.filter((x) => x !== pictureId) : f))}
              onDraw={(next) => void draw(m, next)}
              onRetry={() => {
                const n = notes[m.id];
                if (n) void draw(m, n.tab, n.lost === true ? "first" : false, n.sentAt ?? null);
              }}
              onUse={a ? (look) => look.choices && a.applyScope(look.choices) : null}
              onPictureError={(pictureId) => pictureError(m, pictureId)}
              noFigures={needsResale(studio.shown.deal) ? "needs-resale" : "fixed"}
              unloaded={unloaded}
              onReload={(pictureId) => setUnloaded((u) => ({ ...u, [pictureId]: 0 }))}
              demo={demo}
              untested={untested}
            />
            <div className="min-w-0 space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#b9411d]" data-room-kind-word>{KIND_WORD[r.room] ?? KIND_WORD.other}</p>
                <h4 className="mt-1 text-xl font-bold tracking-tight text-ink-950">{r.label}</h4>
                <p className="mt-0.5 text-sm text-ink-500" data-room-condition>
                  {conditionWords(r.condition)} · {r.finishLevel} finishes · read from the photos
                </p>
              </div>
              {r.issues.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-500">What the photos show needs work</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-ink-900" data-room-issues>
                    {r.issues.map((t) => (
                      <li key={t} className="flex gap-2">
                        <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-thin" />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {r.keep.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-500">Keep unchanged</p>
                  <ul className="mt-1.5 space-y-1 text-sm text-ink-900" data-room-keep>
                    {r.keep.map((t) => (
                      <li key={t} className="flex gap-2">
                        <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-go" />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {items.length > 0 ? (
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-500">The work, in the plan</p>
                  <ul className="mt-1 divide-y divide-ink-100" data-room-lines>
                    {items.map((it) => (
                      <RoomLine key={it.key} item={it} studio={studio} chooseable={choosable.includes(it.key as CategoryKey)} demo={demo} untested={untested} />
                    ))}
                  </ul>
                  {own.length > 0 && (
                    <div className="mt-2 border-t border-ink-200 pt-2 text-sm">
                      <p className="flex flex-wrap items-baseline justify-between gap-2" data-room-cost>
                        <span className="text-ink-700">{ownShared ? "The work on these lines" : "This room's work"}</span>
                        <span className="tabular font-bold text-ink-950">{money(ownCost)}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {[ownShared ? (isOutside(r.room) ? "each of these lines covers the whole outside or the whole lot, not this area alone" : "each of these lines covers the whole house, not this room alone") : null, own.length < items.length ? "flooring and paint are counted once, in the plan" : null].filter(Boolean).join("; ").replace(/^./, (c) => c.toUpperCase()) || "Before the reserve for what photos cannot show."}
                      </p>
                    </div>
                  )}
                  {/* The design's "Profit with this choice": the deal as it stands with the work chosen here. Without a
                      resale value (no sold prices, none entered yet) there is no profit to show: it says so. */}
                  {needsResale(studio.shown.deal) ? (
                    <p className="mt-3 rounded-lg bg-[#f4f7f3] px-3 py-2 text-sm text-ink-700" data-room-profit-needs>
                      The profit with this plan needs your resale value: enter it above.
                    </p>
                  ) : (
                  <p className="mt-3 flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-[#f4f7f3] px-3 py-2 text-sm" data-room-profit>
                    <span className="flex flex-wrap items-center gap-2 text-ink-700">
                      Potential net profit with this plan
                      <StandingChip standing={dealStanding(studio.shown.deal)} />
                    </span>
                    <span className={`tabular font-bold ${TONE[toneOf(dealStanding(studio.shown.deal))].text}`} data-room-profit-value>
                      {money(studio.shown.deal.profit)}
                      <Marks demo={demo} untested={untested} estimate={!demo && resaleIsEstimate(studio.shown.deal)} />
                    </span>
                  </p>
                  )}
                  {!a && <p className="mt-2 text-xs text-ink-500">{needsResale(studio.shown.deal) ? "Once you enter your resale value, each line can be left, refreshed or replaced here." : "The plan is shown as analyzed: this result cannot be changed in Deal Studio."}</p>}
                </div>
              ) : (
                <p className="text-sm text-ink-500" data-room-lines-none>No line of the plan is about this room alone; the whole-house lines are under Renovation budget.</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
