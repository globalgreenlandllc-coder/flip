import { test } from "node:test";
import assert from "node:assert/strict";
import type { PictureRef } from "../api/pictures.ts";
import { unreadAllowance, allowanceOf, DEFAULT_PICTURE_LIMITS } from "../usage/pictures.ts";
import { pictureSignature, type PictureLine } from "./prompt.ts";
import type { RoomLook } from "./looks.ts";
import { housePictureKey, pictureFits, picturesLeft, roomPics, tilePicture } from "./room-pics.ts";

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

test("room pictures: one photo tied to two rooms with the same lines is one renovation picture for both; staging and other lines stay a room's own", () => {
  const FLOORS = look("full", [{ key: "flooring", work: "replace" }, { key: "paint", work: "refresh" }], true);
  const living = pic({ room: "Living room", kind: "living", signature: FLOORS.signature, photoKey: "https://photos.example/open-plan.jpg", photo: "listing" });
  const livingStaged = pic({ room: "Living room", kind: "living", mode: "stage", signature: "stage", photoKey: "https://photos.example/open-plan.jpg" });
  const list = [living, livingStaged];
  // The dining room is on the same photo, with the same lines of the plan (flooring and paint): the same picture.
  const dining = roomPics(list, "Dining", "dining", [FLOORS], "https://photos.example/open-plan.jpg");
  assert.equal(dining.byLook.full?.id, living.id, "drawn for the living room, shown for the dining room too");
  assert.equal(dining.stage, null, "a staged picture is told by the kind of room: not shared");
  assert.equal(dining.stored, null, "…and the dining room has no picture of its own to draw from");
  // Another photo of the dining room: not that picture.
  assert.equal(roomPics(list, "Dining", "dining", [FLOORS], "upload:3").byLook.full, undefined);
  // A kitchen on the same photo has other lines (the kitchen itself): its picture is asked for in other words.
  assert.equal(roomPics(list, "Kitchen", "kitchen", [FLOORS], "https://photos.example/open-plan.jpg").byLook.full, undefined);
  // A room's own picture of the look wins over a shared one made earlier.
  const own = pic({ room: "Dining", kind: "dining", signature: FLOORS.signature, photoKey: "https://photos.example/open-plan.jpg" });
  assert.equal(roomPics([...list, own], "Dining", "dining", [FLOORS], "https://photos.example/open-plan.jpg").byLook.full?.id, own.id);
});

test("areas (2026-11-30): an older picture is matched by its area's kind; one drawn with work the area cannot have is not shown", () => {
  // The owner's yard, read as "other" before areas had kinds: drawn with the house's floors and paint (a floor over the soil).
  const YARD = "Rear/side yard and garden";
  const landscaping = look("full", [{ key: "landscaping", work: "replace" }], true);
  const onTheSoil = pic({ room: YARD, kind: "other", signature: pictureSignature("renovate", [{ key: "flooring", work: "replace" }, { key: "paint", work: "replace" }]), work: "Floors: replace · Paint: replace" });
  const stagedThen = pic({ room: YARD, kind: "other", mode: "stage", signature: "stage", work: "Staged" });
  const yardNow = roomPics([onTheSoil, stagedThen], YARD, "yard", [landscaping], null);
  assert.equal(yardNow.earlier, null, "the floor laid over the soil is not the yard's picture");
  assert.equal(yardNow.byLook.full, undefined);
  assert.equal(yardNow.stage?.id, stagedThen.id, "its staged picture, of the same area, is still its own");
  // Its only kept picture not shown: the photo kept with it is still the yard's, to draw from again or stage (review).
  const onlyThat = roomPics([onTheSoil], YARD, "yard", [landscaping], null);
  assert.equal(onlyThat.stored?.id, onTheSoil.id, "the yard's photo is kept with the picture not shown");
  assert.equal(onlyThat.earlier, null);
  assert.equal(tilePicture(onlyThat, [landscaping]), null);
  assert.equal(tilePicture(yardNow, [landscaping])?.id, stagedThen.id);
  // Drawn again as a yard, it is the yard's look.
  const asYard = pic({ room: YARD, kind: "yard", signature: landscaping.signature, work: "Landscaping: replace" });
  assert.equal(roomPics([onTheSoil, asYard], YARD, "yard", [landscaping], null).byLook.full?.id, asYard.id);
  // An "other" foyer's floors-and-paint picture is the entry's still: the same area, work an entry has.
  const FOYER = "Entry foyer / stair landing";
  const floors = look("full", [{ key: "flooring", work: "replace" }, { key: "paint", work: "replace" }], true);
  const foyerThen = pic({ room: FOYER, kind: "other", signature: floors.signature, work: "Floors: replace · Paint: replace" });
  assert.equal(roomPics([foyerThen], FOYER, "entry", [floors], null).byLook.full?.id, foyerThen.id);
  // Which work fits which area: by the lines in the picture's signature.
  assert.equal(pictureFits("yard", "renovate|landscaping:replace"), true);
  assert.equal(pictureFits("yard", "renovate|flooring:replace,paint:replace"), false);
  assert.equal(pictureFits("exterior", "renovate|exterior:refresh,landscaping:refresh,roof:required"), true);
  assert.equal(pictureFits("other", "renovate|flooring:replace"), false);
  assert.equal(pictureFits("kitchen", "renovate|flooring:replace,kitchen:replace"), true);
  assert.equal(pictureFits("garage", "stage"), true);
  assert.equal(pictureFits("yard", "renovate|"), false);
});

test("areas (review): one photo's picture is two areas' only when it is asked for in the very same words", () => {
  const living = look("full", [{ key: "flooring", work: "replace" }, { key: "paint", work: "replace" }], true);
  const drawnForLiving = pic({ room: "Living room", kind: "living", signature: living.signature, work: "Floors: replace · Paint: replace", photoKey: "upload:3" });
  // A living room open to the dining room: the same lines, the same words: one picture for both.
  assert.equal(roomPics([drawnForLiving], "Dining room", "dining", [living], "upload:3").byLook.full?.id, drawnForLiving.id);
  // A yard and a path both take the landscaping, but a path is drawn in words of its own: two pictures.
  const landscaping = look("full", [{ key: "landscaping", work: "replace" }], true);
  const drawnForYard = pic({ room: "Back yard", kind: "yard", signature: landscaping.signature, work: "Yard: replace", photoKey: "upload:3" });
  const path = roomPics([drawnForYard], "Garden path", "path", [landscaping], "upload:3");
  assert.equal(path.byLook.full, undefined, "the yard's picture is not the path's");
  assert.equal(path.earlier, null);
  // An "other" yard from before is a yard: its picture is another yard's on the same photo.
  const drawnForOldYard = pic({ room: "Rear/side yard and garden", kind: "other", signature: landscaping.signature, work: "Yard: replace", photoKey: "upload:3" });
  assert.equal(roomPics([drawnForOldYard], "Side yard", "yard", [landscaping], "upload:3").byLook.full?.id, drawnForOldYard.id);
});

test("areas (review): the whole-house run draws one picture for two areas only when the words are the same", () => {
  const living = look("full", [{ key: "flooring", work: "replace" }, { key: "paint", work: "replace" }], true);
  const landscaping = look("full", [{ key: "landscaping", work: "replace" }], true);
  assert.equal(housePictureKey("upload:3", "living", living), housePictureKey("upload:3", "dining", living), "a living and a dining room on one photo: one picture");
  assert.notEqual(housePictureKey("upload:3", "yard", landscaping), housePictureKey("upload:3", "path", landscaping), "a yard and a path on one photo: two");
  assert.notEqual(housePictureKey("upload:3", "living", living), housePictureKey("upload:4", "living", living), "another photo: another picture");
  assert.equal(housePictureKey(null, "living", living), null);
  assert.equal(housePictureKey("upload:3", "living", null), null);
});
