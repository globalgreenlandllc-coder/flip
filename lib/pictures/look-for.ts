/**
 * Looking for a picture whose answer was lost (2026-11-30): the request reached the server, or may have, and no
 * answer came back. Before the same picture is drawn (and counted) again, the person's pictures are looked up
 * (GET /api/v1/pictures) and this decides, each time, what comes next. Pure: the screen does the asking and the waiting.
 */
import type { PictureRef } from "../api/pictures";
import { areaKind } from "../engine/rooms";
import { STILL_DRAWING_SECONDS } from "./keep";

/** The picture that was asked for: its room, what it shows, the photo it was drawn from, and the result it is of. */
export interface LostPicture {
  room: string;
  kind: string;
  mode: "renovate" | "stage";
  signature: string;
  photoKey: string | null;
  /** The result the picture was asked for on (lib/pictures/result-id.ts); null on a deal saved before results had one. */
  result: string | null;
}

/**
 * The picture among those the look-up answered: the same room, kind, mode, work and photo, of the same result. A
 * picture of another result is never it, whatever else matches ("upload:1" is every house's first photo). One made
 * before pictures kept their result has none; the look-up answers those only when they were made after the lost
 * request was sent.
 */
export function findLost(pictures: PictureRef[], want: LostPicture): PictureRef | null {
  return (
    pictures.find(
      // The kinds as an area's are told (areaKind of kind and name), on both sides: the server keeps a picture with the
      // kind its screen sent ("other" from a screen opened before areas had kinds), and the area is told when it is read.
      (r) => r.room === want.room && areaKind(r.kind, r.room) === areaKind(want.kind, want.room) && r.mode === want.mode && r.signature === want.signature && (r.photoKey ?? null) === want.photoKey && (r.result ? r.result === want.result : true),
    ) ?? null
  );
}

export type LookNext = "found" | "wait" | "gave-up" | "not-there";

/**
 * What to do after one look-up. Found: show it. Not there, and none of the person's pictures being drawn: the earlier
 * try was not drawn. Not there while any is being drawn (or that cannot be told, `drawing` null): wait and look
 * again, up to the longest a picture can take, then give up saying so. Nothing is taken off the server's count for
 * requests this screen has out itself: one still uploading its photo is not "started" on the server yet, and one the
 * server has finished may not have answered yet, so subtracting them could clear a picture that is still on its way.
 */
export function lookNext(found: boolean, drawing: number | null, waitedMs: number): LookNext {
  if (found) return "found";
  if (drawing === 0) return "not-there";
  return waitedMs < STILL_DRAWING_SECONDS * 1000 ? "wait" : "gave-up";
}
