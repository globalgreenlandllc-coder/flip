"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { CategoryKey, PlanItem, RenovationPlan, ScopeOption } from "@/lib/engine/renovation";
import { choiceKeys } from "@/lib/engine/advisor";
import { conditionWords, ownLines, orderRooms, photoSlots, roomLines, roomSlots, SHARED_LINE, type PhotoSlot, type RoomKind } from "@/lib/engine/rooms";
import type { PhotoFrom, PhotoSource } from "@/lib/pictures/listing-photo";
import { lookInPlan, roomLooks, type LooksAdvisor, type RoomLook } from "@/lib/pictures/looks";
import { createHouseRun, houseList, runSummary, type HouseList, type HouseRun, type HouseRunState, type JobResult, type SkipWhy } from "@/lib/pictures/house-run";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import { dealStanding, toneOf } from "@/lib/engine/deal-line";
import { Marks, OPTION_WORD } from "./advisor";
import type { Studio } from "./studio";
import { needsResale, onOwnResale } from "@/lib/engine/own-resale";
import { resaleIsEstimate } from "./resale";
import type { PhotosUsed } from "./result-view";
import { picturesLeft, roomPics, tilePicture, type RoomPics } from "@/lib/pictures/room-pics";
import { RoomPicture, pictureFile, requestPicture, type LookTab, type PictureKit, type PictureNote } from "./room-pictures";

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
  other: "Room",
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
function RoomPhotos({ room, list, at, setAt, quiet, onBroken }: { room: Room; list: RoomPhoto[]; at: number; setAt(i: number): void; quiet: string; onBroken(url: string): void }) {
  const current = list[Math.min(at, list.length - 1)];
  // A photo that failed before the page's script ran (a saved deal's page arrives with it) never calls onError: it is
  // looked at once the script runs.
  const img = useRef<HTMLImageElement>(null);
  const url = current?.url;
  useEffect(() => {
    const i = img.current;
    if (url && i && i.complete && i.naturalWidth === 0) onBroken(url);
  }, [url, onBroken]);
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
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={img} src={current.url} alt={alt} onError={() => onBroken(current.url)} className="absolute inset-0 h-full w-full object-cover" data-room-photo />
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
}

const SKIP_WORDS: Record<SkipWhy, (names: string, left: number | null) => string> = {
  month: (names, left) => `Left out, because your month has ${left === 1 ? "1 picture" : `${left ?? 0} pictures`} left: ${names}.`,
  drawn: (names) => `Already drawn for this plan: ${names}.`,
  "no-photo": (names) => `No photo here to draw from: ${names}.`,
  "no-work": (names) => `No work in the plan that a photo would show: ${names}.`,
};

/** What a whole-house run would draw, shown before anything is spent; the person says yes once. */
function HouseConfirm({ list, onGo, onClose }: { list: HouseList; onGo(): void; onClose(): void }) {
  const head = useRef<HTMLParagraphElement>(null);
  useEffect(() => head.current?.focus(), []);
  const n = list.uses;
  const why = (["month", "drawn", "no-photo", "no-work"] as SkipWhy[]).map((w) => ({ w, names: list.skip.filter((s) => s.why === w).map((s) => s.room.label) })).filter((g) => g.names.length > 0);
  return (
    <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4 text-sm print:hidden" role="group" aria-label="Picture the whole house" data-house-confirm>
      <p ref={head} tabIndex={-1} className="font-bold text-ink-950 outline-none">
        {n > 0 ? `Draw ${n} picture${n === 1 ? "" : "s"}?` : "Nothing to draw right now"}
      </p>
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
          {why.map((g) => (
            <li key={g.w} data-house-skip={g.w}>
              {SKIP_WORDS[g.w](g.names.join(", "), list.left)}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {n > 0 && (
          <button type="button" onClick={onGo} className="btn-primary text-sm" data-house-go>
            <Icon name="sparkle" className="h-4 w-4" />
            Draw {n} picture{n === 1 ? "" : "s"}
          </button>
        )}
        <button type="button" onClick={onClose} className="btn-secondary text-sm" data-house-cancel>
          {n > 0 ? "Not now" : "Close"}
        </button>
      </div>
    </div>
  );
}

/** The whole-house run as it goes, and what it came to: what was drawn, what was not and why. */
function HouseProgress({ run, onStop, onRest, onClose }: { run: HouseRunState; onStop(): void; onRest(): void; onClose(): void }) {
  const sum = runSummary(run);
  const failed = run.jobs.filter((j) => j.state === "failed");
  const notStarted = run.jobs.filter((j) => j.state === "not-started");
  return (
    <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4 text-sm print:hidden" role="status" aria-live="polite" data-house-progress data-house-running={run.running ? "" : undefined}>
      {run.running ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-bold text-ink-950">
            Drawing the house: {sum.drawn} of {sum.of} drawn
          </p>
          <button type="button" onClick={onStop} className="btn-secondary text-sm" data-house-stop>
            Stop after these
          </button>
        </div>
      ) : (
        <div data-house-summary>
          <p className="font-bold text-ink-950">{sum.drawn === sum.of ? `Drew ${sum.of === 1 ? "the picture" : `all ${sum.of} pictures`}.` : `Drew ${sum.drawn} of ${sum.of} pictures.`}</p>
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
              <button type="button" onClick={onRest} className="btn-secondary text-sm" data-house-rest>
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

/**
 * "See the renovation", room by room (the owner's design: Front / sides / Backyard / Kitchen…). A strip of tiles, one
 * per room the photo reading named (its before and after when a picture is drawn, its condition, the level the plan
 * has it at); then the room on show: its picture viewer with the looks it could have (components/report/
 * room-pictures.tsx), what needs work and what to keep, and the plan's lines for it — the same lines as under "Make
 * the plan yours" (one state: choosing here chooses there). "Picture the whole house" draws every room that needs
 * work at the plan's level, after saying what it will draw and use, and asking once.
 */
export function RoomViews({ assessment, previews, photosUsed, photoSources, studio, plan, demo, untested, savedDeal, pictures }: { assessment: PhotoAssessment; previews: string[]; photosUsed?: PhotosUsed | null; photoSources?: PhotoSource[]; studio: Studio; plan?: RenovationPlan | null; demo: boolean; untested: boolean; savedDeal: boolean; pictures?: PictureKit }) {
  const rooms = orderRooms(assessment.rooms as Room[]);
  const [at, setAt] = useState(0);
  // Each room's own screen state, by its place in the list: the photo on show, a photo the person added there (this
  // browser's link to it, and the name its pictures keep for it), the look on show, what is being drawn, what went wrong.
  const [photoAt, setPhotoAt] = useState<Record<string, number>>({});
  const [added, setAdded] = useState<Record<string, { url: string; key: string } | undefined>>({});
  const [broken, setBroken] = useState<string[]>([]);
  const [tabs, setTabs] = useState<Record<string, LookTab>>({});
  const [drawing, setDrawing] = useState<Record<string, LookTab | undefined>>({});
  const [notes, setNotes] = useState<Record<string, PictureNote | undefined>>({});
  // Pictures whose files are no longer kept (found when they fail to load), and the rooms that had one.
  const [gone, setGone] = useState<string[]>([]);
  const [lost, setLost] = useState<Record<string, boolean>>({});
  // Pictures just drawn and not yet looked at (each is revealed with a sweep, once).
  const [fresh, setFresh] = useState<string[]>([]);
  // The whole-house run: its question, then its progress and what it came to.
  const [house, setHouse] = useState<"closed" | "confirm" | "run">("closed");
  const [run, setRun] = useState<HouseRunState>({ running: false, jobs: [], stopped: null });
  const runner = useRef<HouseRun | null>(null);
  const runRooms = useRef<Map<string, RoomModel>>(new Map());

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
    return { id, room: r, items, looks, planLook: lookInPlan(looks), photos: list, photo, quiet, pics: roomPics(kit?.list ?? [], r.label, r.room, looks, photo ? photo.key : null, gone) };
  });

  /** Ask for one picture of a room (a look, or staged), and bring the room's screen state up to date with what came of it. */
  const draw = useCallback(async (m: RoomModel, tab: LookTab): Promise<JobResult> => {
    const kitAt = kitNow.current;
    const look = tab === "stage" ? null : (m.looks.find((l) => l.id === tab) ?? null);
    if (!kitAt || (tab !== "stage" && !look)) return { ok: false, message: "Your plan does no work this room's photo would show." };
    setDrawing((d) => ({ ...d, [m.id]: tab }));
    setNotes((n) => ({ ...n, [m.id]: undefined }));
    const out = await requestPicture(kitAt, { room: m.room.label, kind: m.room.room, mode: tab === "stage" ? "stage" : "renovate", lines: look ? look.lines : [], photo: m.photo, stored: m.pics.stored });
    setDrawing((d) => ({ ...d, [m.id]: undefined }));
    if (out.ok) {
      setFresh((f) => [...f, out.picture.id]);
      setLost((l) => ({ ...l, [m.id]: false }));
      setTabs((t) => ({ ...t, [m.id]: tab }));
      return { ok: true };
    }
    setNotes((n) => ({ ...n, [m.id]: { message: out.message, again: out.again ? tab : null } }));
    return { ok: false, message: out.message };
  }, []);

  const missing = (m: RoomModel, pictureId: string) => {
    setGone((g) => (g.includes(pictureId) ? g : [...g, pictureId]));
    setLost((l) => ({ ...l, [m.id]: true }));
  };
  const pick = (m: RoomModel, file: File) => {
    const url = URL.createObjectURL(file);
    links.current.push(url);
    setAdded((x) => ({ ...x, [m.id]: { url, key: `added:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` } }));
    setPhotoAt((x) => ({ ...x, [m.id]: 0 }));
    setNotes((n) => ({ ...n, [m.id]: undefined }));
  };

  // The whole house: every room that needs work, at the plan's level.
  const left = picturesLeft(kit?.allowance, "picture");
  const list = houseList(
    models.map((m) => ({ id: m.id, label: m.room.label, level: m.planLook ? (m.planLook.id === "plan" ? "as your plan has it" : m.planLook.label) : null, hasPhoto: !!m.photo || !!m.pics.stored, drawn: !!m.planLook && !!m.pics.byLook[m.planLook.id] })),
    left,
  );
  const startRun = () => {
    if (!runner.current) {
      runner.current = createHouseRun({
        draw: (r) => {
          const m = runRooms.current.get(r.id);
          return m && m.planLook ? draw(m, m.planLook.id) : Promise.resolve({ ok: false as const, message: "Your plan does no work this room's photo would show." });
        },
        onChange: setRun,
      });
    }
    // The rooms as they stand at the question: what was listed is what is drawn, whatever changes on screen meanwhile.
    runRooms.current = new Map(models.map((m) => [m.id, m]));
    if (runner.current.start(list.draw.map((r) => ({ id: r.id, label: r.label })), left)) setHouse("run");
  };
  const anyDrawing = Object.values(drawing).some(Boolean);
  const anyPhoto = models.some((m) => m.photo || m.pics.stored);

  return (
    <div className="mt-5 space-y-4" data-room-views>
      {enabled && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden" data-house-bar>
          <button type="button" onClick={() => setHouse("confirm")} disabled={run.running || house === "confirm" || anyDrawing} className="btn-primary text-sm" data-house-draw>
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
      {enabled && house === "confirm" && <HouseConfirm list={list} onGo={startRun} onClose={() => setHouse("closed")} />}
      {enabled && house === "run" && <HouseProgress run={run} onStop={() => runner.current?.stop()} onRest={() => setHouse("confirm")} onClose={() => setHouse("closed")} />}

      <div role="group" aria-label="Rooms" className="flex gap-2.5 overflow-x-auto pb-1 print:hidden" data-room-strip>
        {models.map((m, i) => {
          const r = m.room;
          const on = i === at;
          const shownPic = tilePicture(m.pics, m.looks);
          const job = house === "run" ? run.jobs.find((j) => j.id === m.id) : undefined;
          const busy = !!drawing[m.id];
          const level = m.planLook ? (m.planLook.id === "plan" ? "Plan: your own mix" : `Plan: ${m.planLook.label}`) : m.looks.length > 0 ? "Plan: no work here" : "Nothing to renovate";
          return (
            <button
              key={`${r.label}-${i}`}
              type="button"
              aria-pressed={on}
              aria-controls={`room-view-${i}`}
              onClick={() => setAt(i)}
              className={`flex w-[10.5rem] shrink-0 flex-col overflow-hidden rounded-[12px] border text-left ${on ? "border-ink-950 ring-1 ring-ink-950" : "border-ink-200 hover:border-ink-400"} bg-white`}
              data-room-tab={r.label}
              data-room-tile-state={job ? job.state : busy ? "drawing" : shownPic ? "pictured" : m.photo ? "photo" : "none"}
            >
              <span className="relative block h-[4.75rem] w-full overflow-hidden bg-gradient-to-br from-[#f3f1ec] to-[#d7d3ca]">
                {shownPic ? (
                  <span className="flex h-full w-full" data-room-tile-pair>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pictureFile(shownPic.id, "source")} alt="" loading="lazy" onError={() => missing(m, shownPic.id)} className="h-full w-1/2 object-cover" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pictureFile(shownPic.id, "after")} alt="" loading="lazy" onError={() => missing(m, shownPic.id)} className="h-full w-1/2 border-l-2 border-white object-cover" />
                    <span className="absolute left-1/2 top-1/2 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-950 shadow">
                      <Icon name="arrow" className="h-3 w-3" strokeWidth={2.4} />
                    </span>
                  </span>
                ) : m.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photo.url} alt="" onError={() => onBroken(m.photo!.url)} className="h-full w-full object-cover" data-room-tile-photo />
                ) : (
                  <Icon name="home" className="absolute left-1/2 top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 text-white/80" strokeWidth={1.2} />
                )}
                {(job || busy) && (
                  <span className={`absolute inset-x-1.5 bottom-1.5 rounded px-1.5 py-0.5 text-center text-[10px] font-bold ${job?.state === "failed" || job?.state === "not-started" ? "bg-white text-ink-950" : "bg-black/70 text-white"}`} data-room-tile-run>
                    {job ? RUN_WORD[job.state] : "Drawing…"}
                  </span>
                )}
                {!job && !busy && !shownPic && m.photo && enabled && m.planLook && <span className="absolute right-1.5 top-1.5 rounded bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-ink-950">Not drawn yet</span>}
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
        const photoNode = <RoomPhotos room={r} list={m.photos} at={photoAt[m.id] ?? 0} setAt={(n) => setPhotoAt((x) => ({ ...x, [m.id]: n }))} quiet={m.quiet} onBroken={onBroken} />;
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
              tab={tabs[m.id] ?? "now"}
              onTab={(tab) => setTabs((t) => ({ ...t, [m.id]: tab }))}
              busy={busy}
              held={run.running}
              note={notes[m.id] ?? null}
              lost={!!lost[m.id]}
              fresh={i === at ? fresh : NONE_FRESH}
              onRevealed={(pictureId) => setFresh((f) => (f.includes(pictureId) ? f.filter((x) => x !== pictureId) : f))}
              onDraw={(tab) => void draw(m, tab)}
              onUse={a ? (look) => look.choices && a.applyScope(look.choices) : null}
              onMissing={(pictureId) => missing(m, pictureId)}
              demo={demo}
              untested={untested}
            />
            <div className="min-w-0 space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#b9411d]">{KIND_WORD[r.room]}</p>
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
                        {[ownShared ? "each of these lines covers the whole house, not this room alone" : null, own.length < items.length ? "flooring and paint are counted once, in the plan" : null].filter(Boolean).join("; ").replace(/^./, (c) => c.toUpperCase()) || "Before the reserve for what photos cannot show."}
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
