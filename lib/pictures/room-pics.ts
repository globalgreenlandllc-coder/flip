/**
 * A room's pictures among a deal's, as its viewer and its tile need them (2026-11-30): which picture is each look's,
 * which is the staged one, which was drawn for an earlier choice of work, and what the month has left.
 *
 * Pure: no React, no network.
 */
import type { PictureRef } from "../api/pictures";
import type { PictureAllowance } from "../usage/pictures";
import { roomLines, type RoomKind } from "../engine/rooms";
import type { LookId, RoomLook } from "./looks";

export interface RoomPics {
  /** The photo kept with the room's latest picture: what a new one is drawn from when no photo is on this screen. */
  stored: PictureRef | null;
  /** The picture drawn for each look, on the photo on show. */
  byLook: Partial<Record<LookId, PictureRef>>;
  stage: PictureRef | null;
  /** The latest renovation picture that is none of the looks now: drawn for an earlier choice of work. */
  earlier: PictureRef | null;
}

/** Two kinds of room whose pictures are asked for in the same words: the same lines of the plan (prompt.ts buildPicturePrompt). */
const sameLines = (a: RoomKind, b: RoomKind) => roomLines(a).join() === roomLines(b).join();

/**
 * The room's pictures for the photo on show. The same work drawn on another photo of the room (the listing's, then the
 * person's own) is another picture; a picture from before photos were named matches any photo. With no photo on this
 * screen, the pictures are those of the photo kept with the room's latest picture. `gone`: pictures whose files are no
 * longer kept.
 *
 * One photo the reading tied to two rooms with the same lines (a living room open to the dining room) gives the same
 * renovation picture for the same work, word for word the same instruction: drawn for one, it is the other's too, and
 * is not drawn (and counted) twice. A staged picture is a room's own: staging is told by the kind of room.
 */
export function roomPics(list: PictureRef[], room: string, kind: RoomKind, looks: RoomLook[], photoKey: string | null, gone: string[] = []): RoomPics {
  const kept = list.filter((r) => !gone.includes(r.id));
  const mine = kept.filter((r) => r.room === room && r.kind === kind);
  const stored = mine[mine.length - 1] ?? null;
  const key = photoKey ?? stored?.photoKey ?? null;
  const shared = key ? kept.filter((r) => !(r.room === room && r.kind === kind) && r.mode === "renovate" && r.photoKey === key && sameLines(r.kind, kind)) : [];
  const here = [...shared, ...mine.filter((r) => !key || !r.photoKey || r.photoKey === key)];
  const latest = (ok: (r: PictureRef) => boolean) => [...here].reverse().find(ok) ?? null;
  const byLook: Partial<Record<LookId, PictureRef>> = {};
  for (const look of looks) {
    const ref = latest((r) => r.mode === "renovate" && r.signature === look.signature);
    if (ref) byLook[look.id] = ref;
  }
  return { stored, byLook, stage: latest((r) => r.mode === "stage"), earlier: latest((r) => r.mode === "renovate" && !looks.some((l) => l.signature === r.signature)) };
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
