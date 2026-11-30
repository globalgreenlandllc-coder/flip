"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { CategoryKey, PlanItem, RenovationPlan, ScopeOption } from "@/lib/engine/renovation";
import { choiceKeys } from "@/lib/engine/advisor";
import { conditionWords, ownLines, orderRooms, photoSlots, roomLines, roomSlots, SHARED_LINE, type PhotoSlot, type RoomKind } from "@/lib/engine/rooms";
import type { PhotoFrom, PhotoSource } from "@/lib/pictures/listing-photo";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import { dealStanding, toneOf } from "@/lib/engine/deal-line";
import { Marks, OPTION_WORD } from "./advisor";
import type { Studio } from "./studio";
import { needsResale, onOwnResale } from "@/lib/engine/own-resale";
import { resaleIsEstimate } from "./resale";
import type { PhotosUsed } from "./result-view";
import { RoomPicture, type PictureKit } from "./room-pictures";
import type { PictureLine } from "@/lib/pictures/prompt";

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
function AddRoomPhoto({ label, onPick, onClear }: { label: string; onPick(file: File): void; onClear: (() => void) | null }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs print:hidden">
      <label className="cursor-pointer font-semibold text-ink-950 underline" data-room-add-photo>
        {label}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f && f.type.startsWith("image/")) onPick(f);
            e.target.value = "";
          }}
          data-room-add-photo-input
        />
      </label>
      {onClear && (
        <button type="button" onClick={onClear} className="font-semibold text-ink-950 underline" data-room-add-photo-clear>
          Use the photo from the analysis again
        </button>
      )}
    </span>
  );
}

/**
 * A room's photo area: its photos as the analysis read them (lib/engine/rooms.ts roomSlots), a photo the person adds
 * here, and, where pictures are set up, the AI picture of the room made from the photo on show.
 */
function RoomPhotoArea({ room, others, slots, matched, sourced, savedDeal, pictures, lines }: { room: Room; others: Room[]; slots: PhotoSlot[]; matched: boolean; sourced: boolean; savedDeal: boolean; pictures?: PictureKit; lines: PictureLine[] }) {
  const [at, setAt] = useState(0);
  // A photo the person added in this room: this browser's link to it, and the name its pictures keep for it.
  const [added, setAdded] = useState<{ url: string; key: string } | null>(null);
  const [broken, setBroken] = useState<string[]>([]);
  // The added photo's link is this browser's own, let go when it is replaced or the view goes.
  useEffect(() => (added ? () => URL.revokeObjectURL(added.url) : undefined), [added]);
  const match = roomSlots(room.photoIndexes, matched ? slots : [], others);
  const ok = (url: string) => !broken.includes(url);
  const onBroken = useCallback((url: string) => setBroken((b) => (b.includes(url) ? b : [...b, url])), []);
  // The room's own photos first; a photo the reading also tied to other rooms is shown only when the room has none of
  // its own, and then captioned with every room it was tied to — never as this room's photo.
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
  const current = list[Math.min(at, list.length - 1)] ?? null;
  const photo = <RoomPhotos room={room} list={list} at={at} setAt={setAt} quiet={quiet} onBroken={onBroken} />;
  if (!pictures) return photo;
  const pick = (file: File) => {
    setAdded({ url: URL.createObjectURL(file), key: `added:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` });
    setAt(0);
  };
  const addLabel = added ? "Use a different photo of mine" : list.some((p) => p.from !== "own") ? "Use my own photo instead" : list.length > 0 ? "Use another photo of mine" : "Add your own photo of this room";
  return (
    <RoomPicture
      kit={pictures}
      room={room.label}
      kind={room.room}
      lines={lines}
      photoUrl={current?.url ?? null}
      photoFrom={current ? current.from : null}
      photoKey={current ? current.key : null}
      photo={photo}
      addPhoto={<AddRoomPhoto label={addLabel} onPick={pick} onClear={added ? () => { setAdded(null); setAt(0); } : null} />}
    />
  );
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

/**
 * "See the renovation", room by room (the owner's design: Front / sides / Backyard / Kitchen…): each room the photo
 * reading named, its condition, what needs work and what to keep, its photos (the person's own or the listing's), and the plan's lines
 * for it — the same lines as under "Make the plan yours" (one state: choosing here chooses there).
 */
export function RoomViews({ assessment, previews, photosUsed, photoSources, studio, plan, demo, untested, savedDeal, pictures }: { assessment: PhotoAssessment; previews: string[]; photosUsed?: PhotosUsed | null; photoSources?: PhotoSource[]; studio: Studio; plan?: RenovationPlan | null; demo: boolean; untested: boolean; savedDeal: boolean; pictures?: PictureKit }) {
  const rooms = orderRooms(assessment.rooms as Room[]);
  const [at, setAt] = useState(0);
  const a = studio.advisor;
  const planNow = a ? a.now.plan : (plan ?? null);
  const choosable = a ? choiceKeys(a.base.basis) : [];
  // Every photo the reading was sent, as this screen can show it: the person's own (this browser's copies) and the
  // listing's (through RenoFlip's own address, when the server signed them for this person).
  const { slots, matched } = photoSlots(photoSources, previews, photosUsed ? photosUsed.uploaded : null);
  return (
    <div className="mt-5 space-y-4" data-room-views>
      <div role="group" aria-label="Rooms" className="flex gap-2 overflow-x-auto pb-1 print:hidden">
        {rooms.map((r, i) => (
          <button
            key={`${r.label}-${i}`}
            type="button"
            aria-pressed={i === at}
            aria-controls={`room-view-${i}`}
            onClick={() => setAt(i)}
            className={`flex min-w-[8.5rem] shrink-0 flex-col items-start rounded-[10px] border px-3.5 py-2.5 text-left ${i === at ? "border-ink-950 bg-ink-950 text-white" : "border-ink-200 bg-white text-ink-900 hover:border-ink-400"}`}
            data-room-tab={r.label}
          >
            <span className="text-sm font-bold">{r.label}</span>
            <span className={`text-[11px] ${i === at ? "text-[#c3ccd0]" : "text-ink-500"}`}>{conditionWords(r.condition)}</span>
          </button>
        ))}
      </div>
      {rooms.map((r, i) => {
        const items = roomLines(r.room)
          .map((k) => planNow?.items.find((it) => it.key === k))
          .filter((it): it is PlanItem => !!it);
        const own = items.filter((it) => ownLines(r.room).includes(it.key));
        const ownShared = own.some((it) => SHARED_LINE[it.key]);
        const ownCost = own.reduce((s, it) => {
          const line = a?.now.cost.lines.find((l) => l.key === it.key);
          return s + (line ? line.used : it.action === "refresh" || it.action === "replace" || it.action === "required" ? it.costLikely : 0);
        }, 0);
        // The work the plan does on this room's lines, as a picture of it draws it.
        const lines: PictureLine[] = items
          .filter((it) => it.action === "refresh" || it.action === "replace" || it.action === "required")
          .map((it) => ({ key: it.key, work: it.action as PictureLine["work"] }));
        return (
          <section key={`${r.label}-${i}`} id={`room-view-${i}`} aria-label={r.label} hidden={i !== at} className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] print:break-inside-avoid" data-room-view={r.label} data-room-kind={r.room}>
            <RoomPhotoArea room={r} others={rooms.filter((o) => o !== r)} slots={slots} matched={matched} sourced={!!photoSources} savedDeal={savedDeal} pictures={pictures} lines={lines} />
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
