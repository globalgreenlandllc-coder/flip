import { test } from "node:test";
import assert from "node:assert/strict";
import { conditionWords, orderRooms, photoSlots, roomLines, roomSlots, SHARED_LINE } from "./rooms.ts";
import type { PhotoSource } from "../pictures/listing-photo.ts";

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

test("rooms: without a list of where the photos came from, the uploads are matched only when every one was read", () => {
  const p = ["blob:a", "blob:b", "blob:c"];
  // Three uploads, all read: photo 2 is the second upload; photo 5 was a listing photo, not shown.
  const all = photoSlots(undefined, p, 3);
  assert.equal(all.matched, true);
  assert.deepEqual(roomSlots([2, 5, 2], all.slots), { shown: [{ from: "own", url: "blob:b", key: "upload:1" }], shared: [], hidden: { own: 0, listing: 1 } });
  // An upload was left out of the reading: the numbering no longer matches, and that is said, not guessed.
  assert.equal(photoSlots(undefined, p, 2).matched, false);
  assert.equal(photoSlots(undefined, p, null).matched, false);
  // No uploads on this screen (a saved deal from before the list, or listing photos only): nothing shown, nothing guessed.
  const none = photoSlots(undefined, [], 0);
  assert.deepEqual(roomSlots([1, 2], none.slots), { shown: [], shared: [], hidden: { own: 0, listing: 2 } });
});

test("rooms: with the list, uploads and listing photos are each shown where they are, by the reading's numbering", () => {
  // Photo 1: the second upload (the first was left out of the reading for its size); photo 2: a listing photo the
  // server signed; photo 3: a photo link it did not sign (not shown); photo 4: the first upload.
  const sources: PhotoSource[] = [
    { from: "upload", n: 1 },
    { from: "listing", url: "https://photos.example.com/k.jpg", sig: "a".repeat(32) },
    { from: "link", url: "https://photos.example.com/b.jpg" },
    { from: "upload", n: 0 },
  ];
  const { slots, matched } = photoSlots(sources, ["blob:first", "blob:second"], 1);
  assert.equal(matched, true);
  assert.deepEqual(slots, [
    { from: "own", url: "blob:second", key: "upload:1" },
    { from: "listing", url: `/api/v1/pictures/listing-photo?u=${encodeURIComponent("https://photos.example.com/k.jpg")}&s=${"a".repeat(32)}`, key: "https://photos.example.com/k.jpg" },
    { from: "link", url: null, key: "https://photos.example.com/b.jpg" },
    { from: "own", url: "blob:first", key: "upload:0" },
  ]);
  assert.deepEqual(roomSlots([2], slots).shown, [slots[1]]);
  assert.deepEqual(roomSlots([3, 4], slots), { shown: [{ from: "own", url: "blob:first", key: "upload:0" }], shared: [], hidden: { own: 0, listing: 1 } });
  // A saved deal keeps no uploads: its upload photos are hidden as the person's own, its listing photos still shown.
  const saved = photoSlots(sources, [], null);
  assert.deepEqual(roomSlots([1, 2, 4], saved.slots), { shown: [saved.slots[1] as { from: "listing"; url: string; key: string }], shared: [], hidden: { own: 2, listing: 0 } });
});

test("rooms: a photo the reading tied to other rooms too is never called this room's own", () => {
  const { slots } = photoSlots(undefined, ["blob:1", "blob:2", "blob:3"], 3);
  const others = [{ label: "Kitchen", photoIndexes: [1, 3] }, { label: "Dining", photoIndexes: [3] }];
  // Photo 2 is this room's alone; photo 1 is shared with the kitchen; photo 3 with the kitchen and the dining room.
  assert.deepEqual(roomSlots([1, 2, 3], slots, others), {
    shown: [{ from: "own", url: "blob:2", key: "upload:1" }],
    shared: [{ slot: { from: "own", url: "blob:1", key: "upload:0" }, with: ["Kitchen"] }, { slot: { from: "own", url: "blob:3", key: "upload:2" }, with: ["Kitchen", "Dining"] }],
    hidden: { own: 0, listing: 0 },
  });
  // The stand-in reading gives the kitchen and the hall bath both photo 1: neither calls it its own.
  assert.deepEqual(roomSlots([1], slots.slice(0, 2), [{ label: "Kitchen", photoIndexes: [1] }]), { shown: [], shared: [{ slot: { from: "own", url: "blob:1", key: "upload:0" }, with: ["Kitchen"] }], hidden: { own: 0, listing: 0 } });
});
