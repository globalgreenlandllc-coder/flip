import { test } from "node:test";
import assert from "node:assert/strict";
import { findLost, lookNext, type LostPicture } from "./look-for.ts";
import { STILL_DRAWING_SECONDS } from "./keep.ts";
import type { PictureRef } from "../api/pictures.ts";

const HOUSE_1 = "11111111-1111-4111-8111-111111111111";
const HOUSE_2 = "22222222-2222-4222-8222-222222222222";
const ref = (id: string, over: Partial<PictureRef> = {}): PictureRef => ({ id: `0000000${id}-0000-4000-8000-000000000000`, room: "Kitchen", kind: "kitchen", mode: "renovate", signature: "renovate|kitchen:replace", work: "Kitchen: replace", madeAt: "2026-11-30T08:00:00.000Z", photoKey: "upload:1", ...over });
const want: LostPicture = { room: "Kitchen", kind: "kitchen", mode: "renovate", signature: "renovate|kitchen:replace", photoKey: "upload:1", result: HOUSE_2 };

test("a lost picture is found only in its own result: another house's kitchen from the same \"upload:1\" is never it", () => {
  const mondays = ref("1", { result: HOUSE_1 });
  assert.equal(findLost([mondays], want), null, "same room, work and photo key, another house");
  const ours = ref("2", { result: HOUSE_2 });
  assert.equal(findLost([mondays, ours], want)?.id, ours.id);
  // Made before pictures kept their result: the look-up answers such a picture only when it was made after the lost request was sent.
  assert.equal(findLost([ref("3")], want)?.id, ref("3").id);
  assert.equal(findLost([ref("4", { result: HOUSE_2, signature: "renovate|kitchen:refresh" })], want), null, "other work is another picture");
  assert.equal(findLost([ref("5", { result: HOUSE_2, photoKey: "upload:2" })], want), null, "another photo is another picture");
});

test("while any of the person's pictures is being drawn, the look waits: nothing is taken off for this screen's own requests", () => {
  // Case from the check: this screen has another room's draw out, still uploading its photo (not "started" on the
  // server yet); the server says one picture is being drawn: the lost one. Subtracting the screen's own request would
  // say none is, and clear a picture still on its way.
  assert.equal(lookNext(false, 1, 0), "wait");
  assert.equal(lookNext(false, 2, 30_000), "wait");
  assert.equal(lookNext(false, null, 10_000), "wait", "not known: waits, never takes it as none");
  assert.equal(lookNext(false, 0, 0), "not-there");
  assert.equal(lookNext(true, 3, 0), "found");
  assert.equal(lookNext(false, 1, STILL_DRAWING_SECONDS * 1000), "gave-up", "past the longest a picture can take, it stops waiting and says so");
});

test("areas (2026-11-30): a lost picture is found whichever way its area's kind was sent: as \"other\" by a screen opened before, or as the area", () => {
  const FOYER = "Entry foyer / stair landing";
  const sentAsOther = ref("6", { room: FOYER, kind: "other", signature: "renovate|flooring:replace,paint:replace", result: HOUSE_2 });
  const sentAsEntry = ref("7", { room: FOYER, kind: "entry", signature: "renovate|flooring:replace,paint:replace", result: HOUSE_2 });
  const asked = (kind: string): LostPicture => ({ room: FOYER, kind, mode: "renovate", signature: "renovate|flooring:replace,paint:replace", photoKey: "upload:1", result: HOUSE_2 });
  assert.equal(findLost([sentAsOther], asked("other"))?.id, sentAsOther.id);
  assert.equal(findLost([sentAsOther], asked("entry"))?.id, sentAsOther.id);
  assert.equal(findLost([sentAsEntry], asked("other"))?.id, sentAsEntry.id);
  // Another area's picture is not it, whatever the kinds.
  assert.equal(findLost([ref("8", { room: "Dining room", kind: "other", signature: "renovate|flooring:replace,paint:replace", result: HOUSE_2 })], asked("other")), null);
});
