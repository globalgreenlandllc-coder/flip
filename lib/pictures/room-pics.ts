/**
 * A room's pictures among a deal's, as its viewer and its tile need them (2026-11-30): which picture is each look's,
 * which is the staged one, which was drawn for an earlier choice of work, and what the month has left.
 *
 * Pure: no React, no network.
 */
import type { PictureRef } from "../api/pictures";
import type { PictureAllowance } from "../usage/pictures";
import { areaKind, roomLines, type RoomKind } from "../engine/rooms";
import type { LookId, RoomLook } from "./looks";
import { buildPicturePrompt, sameInstruction } from "./prompt";

export interface RoomPics {
  /** The photo kept with the room's latest picture: what a new one is drawn from when no photo is on this screen. */
  stored: PictureRef | null;
  /** The picture drawn for each look, on the photo on show. */
  byLook: Partial<Record<LookId, PictureRef>>;
  stage: PictureRef | null;
  /** The latest renovation picture that is none of the looks now: drawn for an earlier choice of work. */
  earlier: PictureRef | null;
}

/** A kept picture's area kind, as an area's is told (an "other" picture from before 2026-11-30, by its room's name). */
const refKind = (r: PictureRef): RoomKind => areaKind(r.kind, r.room);

/**
 * A renovation picture drawn with work this kind of area cannot have is not this area's (2026-11-30: a yard read as a
 * room had been drawn with the house's floors and paint, a wood floor over the soil). Its signature lists its lines
 * (prompt.ts pictureSignature): each must be one of the area's. A staged picture always fits.
 */
export function pictureFits(kind: RoomKind, signature: string): boolean {
  if (!signature.startsWith("renovate|")) return true;
  const allowed = new Set<string>(roomLines(kind));
  const keys = signature.slice("renovate|".length).split(",").filter(Boolean).map((p) => p.split(":")[0]);
  return keys.length > 0 && keys.every((k) => allowed.has(k));
}

/**
 * The room's pictures for the photo on show. The same work drawn on another photo of the room (the listing's, then the
 * person's own) is another picture; a picture from before photos were named matches any photo. With no photo on this
 * screen, the pictures are those of the photo kept with the room's latest picture. `gone`: pictures whose files are no
 * longer kept.
 *
 * One photo the reading tied to two rooms whose picture for the same work is asked for word for word the same (a living
 * room open to the dining room; prompt.ts sameInstruction, not merely the same lines: a yard and a path both take the
 * landscaping, in words of their own) gives one renovation picture: drawn for one, it is the other's too, and is not
 * drawn (and counted) twice. A staged picture is a room's own: staging is told by the kind of room.
 */
export function roomPics(list: PictureRef[], room: string, kind: RoomKind, looks: RoomLook[], photoKey: string | null, gone: string[] = []): RoomPics {
  const there = list.filter((r) => !gone.includes(r.id));
  // The photo kept with the room's latest picture, whatever that picture shows: a picture not shown as the room's (its
  // work does not fit the area) still keeps the room's photo, to draw it again from or stage it (2026-11-30, review).
  const all = there.filter((r) => r.room === room && refKind(r) === kind);
  const stored = all[all.length - 1] ?? null;
  // Shown as the room's looks: only the pictures whose work this kind of area can have.
  const kept = there.filter((r) => pictureFits(kind, r.signature));
  const mine = kept.filter((r) => r.room === room && refKind(r) === kind);
  const key = photoKey ?? stored?.photoKey ?? null;
  const shared = key ? kept.filter((r) => !(r.room === room && refKind(r) === kind) && r.mode === "renovate" && r.photoKey === key && sameInstruction(refKind(r), kind, r.signature)) : [];
  const here = [...shared, ...mine.filter((r) => !key || !r.photoKey || r.photoKey === key)];
  const latest = (ok: (r: PictureRef) => boolean) => [...here].reverse().find(ok) ?? null;
  const byLook: Partial<Record<LookId, PictureRef>> = {};
  for (const look of looks) {
    const ref = latest((r) => r.mode === "renovate" && r.signature === look.signature);
    if (ref) byLook[look.id] = ref;
  }
  return { stored, byLook, stage: latest((r) => r.mode === "stage"), earlier: latest((r) => r.mode === "renovate" && !looks.some((l) => l.signature === r.signature)) };
}

/**
 * What makes two areas' pictures one picture in the whole-house run: the same photo, the same work, and the instruction
 * word for word (a yard and a path take the same line in words of their own: two pictures). Null: nothing to draw.
 */
export function housePictureKey(photoKey: string | null, kind: RoomKind, look: Pick<RoomLook, "signature" | "lines"> | null): string | null {
  if (!photoKey || !look) return null;
  return `${photoKey}|${look.signature}|${buildPicturePrompt({ kind, mode: "renovate", lines: look.lines }) ?? ""}`;
}

/** The picture that best shows a room on its tile: the plan's look, else any look drawn, else an earlier one, else staged. */
export function tilePicture(pics: RoomPics, looks: RoomLook[]): PictureRef | null {
  const inPlan = looks.find((l) => l.inPlan);
  return (inPlan && pics.byLook[inPlan.id]) || looks.map((l) => pics.byLook[l.id]).find(Boolean) || pics.earlier || pics.stage || null;
}

/** Pictures of a kind left this month; null when the month's count is not known. */
export function picturesLeft(a: PictureAllowance | null | undefined, kind: "picture" | "stage"): number | null {
  if (!a || a.unread) return null;
  return Math.max(0, a[kind].limit - a[kind].used);
}
