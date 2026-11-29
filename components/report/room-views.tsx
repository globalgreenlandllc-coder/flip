"use client";

import { useState } from "react";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { CategoryKey, PlanItem, RenovationPlan, ScopeOption } from "@/lib/engine/renovation";
import { choiceKeys } from "@/lib/engine/advisor";
import { conditionWords, ownLines, orderRooms, roomLines, roomPhotos, SHARED_LINE, type RoomKind } from "@/lib/engine/rooms";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { Marks, OPTION_WORD } from "./advisor";
import type { Studio } from "./studio";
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

/**
 * The room's photos: the person's own, when this screen holds them and they can be matched to the room. This is the
 * place a before/after picture of the room's chosen work goes (the next stage); the room, its chosen work and its cost
 * are passed in so it can.
 */
function RoomPhotos({ room, others, previews, photosUsed, savedDeal }: { room: Room; others: Room[]; previews: string[]; photosUsed?: PhotosUsed | null; savedDeal: boolean }) {
  const [shown, setShown] = useState(0);
  const match = roomPhotos(room.photoIndexes, previews.length, photosUsed ? photosUsed.uploaded : null, others);
  // The room's own photos first; a photo the reading also tied to other rooms is shown only when the room has none of
  // its own, and then captioned with every room it was tied to — never as this room's photo.
  const own = match.shown.map((i) => ({ url: previews[i], with: null as string[] | null })).filter((p) => p.url);
  const sharedOnes = match.shared.map((s) => ({ url: previews[s.index], with: s.with })).filter((p) => p.url);
  const list = own.length > 0 ? own : sharedOnes;
  const current = list[Math.min(shown, list.length - 1)];
  const quiet = (text: string) => (
    <div className="relative flex min-h-[260px] flex-col justify-end overflow-hidden rounded-[12px] bg-gradient-to-br from-[#f3f1ec] via-[#e6e3dc] to-[#d7d3ca] p-5" data-room-photos="none">
      <Icon name="home" className="absolute -right-6 -top-4 h-48 w-48 text-white/55" strokeWidth={1} />
      <p className="relative max-w-sm text-sm leading-relaxed text-ink-700">{text}</p>
    </div>
  );
  if (current) {
    const caption = current.with ? `A photo the reading tied to ${[room.label, ...current.with].join(" and ")}` : `Your photo${own.length === 1 ? "" : "s"} · as it is`;
    return (
      <div className="relative min-h-[260px] overflow-hidden rounded-[12px] bg-ink-100" data-room-photos={own.length > 0 ? "own" : "shared"} data-room-photo-count={list.length}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.url} alt={current.with ? `Your photo the reading tied to ${[room.label, ...current.with].join(" and ")}` : `Your photo of the ${room.label.toLowerCase()}`} className="absolute inset-0 h-full w-full object-cover" />
        <span className="absolute left-3 top-3 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-md bg-white/95 px-2.5 py-1.5 text-xs font-bold text-ink-900" data-room-photo-caption>
          <Icon name="camera" className="h-4 w-4 shrink-0" />
          {caption}
        </span>
        {list.length > 1 && (
          <div className="absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] gap-2 overflow-x-auto print:hidden">
            {list.map((p, i) => (
              <button key={p.url} type="button" onClick={() => setShown(i)} aria-label={`Show photo ${i + 1} of this room`} aria-pressed={i === shown} className={`h-11 w-14 shrink-0 overflow-hidden rounded-md border-2 ${i === shown ? "border-white" : "border-transparent opacity-80"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (savedDeal) return quiet("Photos are not kept with a saved deal, so this room is described from what was read in them when it was analyzed.");
  if (!match.matched) return quiet("Not every photo you added was read, so which of your photos show this room cannot be matched; they are all in the analysis above.");
  if (match.fromListing > 0) return quiet(`This room was read from ${match.fromListing} of the listing's photo${match.fromListing === 1 ? "" : "s"}. RenoFlip does not keep or show a listing's photos.`);
  return quiet("None of the photos read showed this room clearly.");
}

/** A line of the plan as a room view shows it: the same line as under "Make the plan yours", changed in one place. */
function RoomLine({ item, studio, chooseable, demo, untested }: { item: PlanItem; studio: Studio; chooseable: boolean; demo: boolean; untested: boolean }) {
  const a = studio.advisor;
  const option: ScopeOption = item.action === "refresh" || item.action === "replace" ? item.action : "skip";
  const cost = a ? a.now.cost.lines.find((l) => l.key === item.key) : null;
  const used = cost ? cost.used : item.action === "refresh" || item.action === "replace" || item.action === "required" ? item.costLikely : 0;
  const shared = SHARED_LINE[item.key];
  const status = item.action === "required" ? "Required: a system stays in the plan" : item.action === "inspect" ? (item.costLikely > 0 ? "Not in the photos · budgeted until seen" : "Not in the photos · check on site") : null;
  return (
    <li className="space-y-2 py-3" data-room-line={item.key} data-room-line-option={chooseable ? option : item.action}>
      <div className="min-w-0">
        <p className="font-semibold text-ink-950">{item.label}</p>
        <p className="mt-0.5 text-xs text-ink-500">
          {status ?? (item.need === "none" ? "At par for the block" : item.need === "replace" ? "Needs a full replace" : "Needs a refresh")}
          {shared ? ` · ${shared}: changing it here changes it everywhere` : ""}
        </p>
        {item.valueAdded > 0 && (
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
 * reading named, its condition, what needs work and what to keep, the person's own photos of it, and the plan's lines
 * for it — the same lines as under "Make the plan yours" (one state: choosing here chooses there).
 */
export function RoomViews({ assessment, previews, photosUsed, studio, plan, demo, untested, savedDeal, pictures }: { assessment: PhotoAssessment; previews: string[]; photosUsed?: PhotosUsed | null; studio: Studio; plan?: RenovationPlan | null; demo: boolean; untested: boolean; savedDeal: boolean; pictures?: PictureKit }) {
  const rooms = orderRooms(assessment.rooms as Room[]);
  const [at, setAt] = useState(0);
  const a = studio.advisor;
  const planNow = a ? a.now.plan : (plan ?? null);
  const choosable = a ? choiceKeys(a.base.basis) : [];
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
        return (
          <section key={`${r.label}-${i}`} id={`room-view-${i}`} aria-label={r.label} hidden={i !== at} className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] print:break-inside-avoid" data-room-view={r.label} data-room-kind={r.room}>
            {(() => {
              const photos = <RoomPhotos room={r} others={rooms.filter((o) => o !== r)} previews={previews} photosUsed={photosUsed} savedDeal={savedDeal} />;
              if (!pictures) return photos;
              // The photo an AI picture of this room is made from: its own, or one the reading also tied to other rooms.
              const match = roomPhotos(r.photoIndexes, previews.length, photosUsed ? photosUsed.uploaded : null, rooms.filter((o) => o !== r));
              const photoUrl = previews[match.shown[0]] ?? (match.shared[0] ? previews[match.shared[0].index] : undefined) ?? null;
              // The work the plan does on this room's lines, as the picture draws it.
              const lines: PictureLine[] = roomLines(r.room)
                .map((k) => planNow?.items.find((it) => it.key === k))
                .filter((it): it is PlanItem => !!it && (it.action === "refresh" || it.action === "replace" || it.action === "required"))
                .map((it) => ({ key: it.key, work: it.action as PictureLine["work"] }));
              return <RoomPicture kit={pictures} room={r.label} kind={r.room} lines={lines} photoUrl={photoUrl} photo={photos} />;
            })()}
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
                        <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-[#b9411d]" />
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
                  {/* The design's "Profit with this choice": the deal as it stands with the work chosen here. */}
                  <p className="mt-3 flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-[#f4f7f3] px-3 py-2 text-sm" data-room-profit>
                    <span className="text-ink-700">Potential net profit with this plan</span>
                    <span className={`tabular font-bold ${studio.shown.deal.profit < 0 ? "text-pass" : "text-ink-950"}`}>
                      {money(studio.shown.deal.profit)}
                      <Marks demo={demo} untested={untested} estimate={!demo && resaleIsEstimate(studio.shown.deal)} />
                    </span>
                  </p>
                  {!a && <p className="mt-2 text-xs text-ink-500">The plan is shown as analyzed: this result cannot be changed in Deal Studio.</p>}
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
