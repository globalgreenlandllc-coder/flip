import { test } from "node:test";
import assert from "node:assert/strict";
import { conditionWords, orderRooms, roomLines, roomPhotos, SHARED_LINE } from "./rooms.ts";

test("rooms: each kind shows its own lines, inside rooms add flooring and paint, the outside does not", () => {
  assert.deepEqual(roomLines("kitchen"), ["kitchen", "flooring", "paint"]);
  assert.deepEqual(roomLines("bathroom"), ["baths", "flooring", "paint"]);
  assert.deepEqual(roomLines("exterior"), ["exterior", "landscaping", "windows", "roof"]);
  assert.deepEqual(roomLines("bedroom"), ["flooring", "paint"]);
  assert.deepEqual(roomLines("garage"), []);
  // A line seen from several views is said to be one line.
  for (const k of ["flooring", "paint", "exterior", "baths"] as const) assert.ok(SHARED_LINE[k]);
});

test("rooms: the outside first, then the kitchen and the baths, then the rest in the reading's order", () => {
  const rooms = [{ room: "bedroom" as const, n: 1 }, { room: "bathroom" as const, n: 2 }, { room: "exterior" as const, n: 3 }, { room: "living" as const, n: 4 }, { room: "kitchen" as const, n: 5 }, { room: "exterior" as const, n: 6 }];
  assert.deepEqual(orderRooms(rooms).map((r) => r.n), [3, 6, 5, 2, 1, 4]);
});

test("rooms: the condition in words, held to the 1–5 scale", () => {
  assert.equal(conditionWords(2), "2 of 5 · heavily dated");
  assert.equal(conditionWords(9), "5 of 5 · recently renovated");
  assert.equal(conditionWords(0), "1 of 5 · gut it");
});

test("rooms: a room's photos are the person's own uploads when every upload was read, in the reading's numbering", () => {
  // Three uploads, all read: photo 2 is the second upload; photo 5 was a listing photo (not kept here).
  assert.deepEqual(roomPhotos([2, 5, 2], 3, 3), { shown: [1], shared: [], fromListing: 1, matched: true });
  // An upload was left out of the reading: the numbering no longer matches, and that is said, not guessed.
  assert.deepEqual(roomPhotos([1, 2], 3, 2), { shown: [], shared: [], fromListing: 0, matched: false });
  assert.deepEqual(roomPhotos([1], 3, null), { shown: [], shared: [], fromListing: 0, matched: false });
  // No uploads on this screen (a saved deal, or listing photos only): nothing to show, nothing guessed.
  assert.deepEqual(roomPhotos([1, 2], 0, 0), { shown: [], shared: [], fromListing: 2, matched: true });
});

test("rooms: a photo the reading tied to other rooms too is never called this room's own", () => {
  const others = [{ label: "Kitchen", photoIndexes: [1, 3] }, { label: "Dining", photoIndexes: [3] }];
  // Photo 2 is this room's alone; photo 1 is shared with the kitchen; photo 3 with the kitchen and the dining room.
  assert.deepEqual(roomPhotos([1, 2, 3], 3, 3, others), { shown: [1], shared: [{ index: 0, with: ["Kitchen"] }, { index: 2, with: ["Kitchen", "Dining"] }], fromListing: 0, matched: true });
  // The stand-in reading gives the kitchen and the hall bath both photo 1: neither calls it its own.
  assert.deepEqual(roomPhotos([1], 2, 2, [{ label: "Kitchen", photoIndexes: [1] }]), { shown: [], shared: [{ index: 0, with: ["Kitchen"] }], fromListing: 0, matched: true });
});
