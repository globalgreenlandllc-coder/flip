import { test } from "node:test";
import assert from "node:assert/strict";
import type { PictureRef } from "../api/pictures.ts";
import { unreadAllowance, allowanceOf, DEFAULT_PICTURE_LIMITS } from "../usage/pictures.ts";
import { pictureSignature, type PictureLine } from "./prompt.ts";
import type { RoomLook } from "./looks.ts";
import { picturesLeft, roomPics, tilePicture } from "./room-pics.ts";

const look = (id: RoomLook["id"], lines: PictureLine[], inPlan = false): RoomLook => ({ id, label: id, lines, signature: pictureSignature("renovate", lines), work: [], inPlan, choices: null, figures: null });
const COSMETIC = look("cosmetic", [{ key: "kitchen", work: "refresh" }]);
const FULL = look("full", [{ key: "kitchen", work: "replace" }], true);
const LOOKS = [COSMETIC, FULL];
let n = 0;
const pic = (over: Partial<PictureRef> = {}): PictureRef => ({ id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, room: "Kitchen", kind: "kitchen", mode: "renovate", signature: FULL.signature, work: "Kitchen: replace", madeAt: "2026-11-30T00:00:00Z", ...over });

test("room pictures: each look has its own picture; another room's, another kind's and a deleted one are not this room's", () => {
  const cosmetic = pic({ signature: COSMETIC.signature });
  const full = pic();
  const elsewhere = pic({ room: "Hall bath", kind: "bathroom" });
  const sameNameOtherKind = pic({ kind: "bathroom" });
  const deleted = pic({ signature: COSMETIC.signature });
  const pics = roomPics([cosmetic, full, elsewhere, sameNameOtherKind, deleted], "Kitchen", "kitchen", LOOKS, null, [deleted.id]);
  assert.equal(pics.byLook.cosmetic?.id, cosmetic.id);
  assert.equal(pics.byLook.full?.id, full.id);
  assert.equal(pics.stage, null);
  assert.equal(pics.earlier, null);
  assert.equal(pics.stored?.id, full.id, "the photo kept with the room's latest picture still kept");
});

test("room pictures: the latest of the same look wins; a staged one is its own; work that is no look now is \"earlier\"", () => {
  const first = pic();
  const again = pic();
  const staged = pic({ mode: "stage", signature: "stage", work: "Staged" });
  const old = pic({ signature: pictureSignature("renovate", [{ key: "kitchen", work: "replace" }, { key: "paint", work: "replace" }]) });
  const older = pic({ signature: "renovate|flooring:refresh" });
  const pics = roomPics([older, first, old, again, staged], "Kitchen", "kitchen", LOOKS, null);
  assert.equal(pics.byLook.full?.id, again.id);
  assert.equal(pics.byLook.cosmetic, undefined);
  assert.equal(pics.stage?.id, staged.id);
  assert.equal(pics.earlier?.id, old.id, "the latest picture whose work is none of the looks now");
});

test("room pictures: the same work on another photo of the room is another picture; one from before photos were named matches any", () => {
  const onListing = pic({ photoKey: "https://photos.example/kitchen.jpg", photo: "listing" });
  const onMine = pic({ photoKey: "added:abc123" });
  const unnamed = pic({ signature: COSMETIC.signature });
  const list = [unnamed, onListing, onMine];
  assert.equal(roomPics(list, "Kitchen", "kitchen", LOOKS, "https://photos.example/kitchen.jpg").byLook.full?.id, onListing.id);
  assert.equal(roomPics(list, "Kitchen", "kitchen", LOOKS, "added:abc123").byLook.full?.id, onMine.id);
  assert.equal(roomPics(list, "Kitchen", "kitchen", LOOKS, "upload:0").byLook.full, undefined, "no picture of this look on this photo yet");
  assert.equal(roomPics(list, "Kitchen", "kitchen", LOOKS, "upload:0").byLook.cosmetic?.id, unnamed.id);
  // No photo on this screen (a saved deal): the pictures of the photo kept with the latest picture.
  assert.equal(roomPics(list, "Kitchen", "kitchen", LOOKS, null).byLook.full?.id, onMine.id);
});

test("room pictures: a tile shows the plan's look first, then any look drawn, then an earlier picture, then the staged one", () => {
  const cosmetic = pic({ signature: COSMETIC.signature });
  const full = pic();
  const staged = pic({ mode: "stage", signature: "stage" });
  const old = pic({ signature: "renovate|paint:replace" });
  const of = (list: PictureRef[]) => tilePicture(roomPics(list, "Kitchen", "kitchen", LOOKS, null), LOOKS)?.id ?? null;
  assert.equal(of([cosmetic, staged, old, full]), full.id, "the look in the plan");
  assert.equal(of([staged, old, cosmetic]), cosmetic.id);
  assert.equal(of([staged, old]), old.id);
  assert.equal(of([staged]), staged.id);
  assert.equal(of([]), null);
});

test("room pictures: what the month has left is the server's count, or not known", () => {
  const at = new Date("2026-11-30T12:00:00Z");
  assert.equal(picturesLeft(allowanceOf(DEFAULT_PICTURE_LIMITS, { picture: 3, stage: 5 }, at), "picture"), 7);
  assert.equal(picturesLeft(allowanceOf(DEFAULT_PICTURE_LIMITS, { picture: 3, stage: 5 }, at), "stage"), 0);
  assert.equal(picturesLeft(allowanceOf(DEFAULT_PICTURE_LIMITS, { picture: 99, stage: 0 }, at), "picture"), 0);
  assert.equal(picturesLeft(unreadAllowance(DEFAULT_PICTURE_LIMITS, at), "picture"), null, "a month that could not be read claims nothing");
  assert.equal(picturesLeft(null, "picture"), null);
});
