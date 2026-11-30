import { test } from "node:test";
import assert from "node:assert/strict";
import { REPAIR_OF_CONDITION, isFinderRepair, keptNoPhotos } from "./no-photos-mark.ts";
import { REPAIR_CONDITION } from "./screen.ts";
import { photoReasons } from "./gate.ts";
import { noPhotosNote, repairWords } from "../finder/no-photos.ts";

test("the condition each repair stands for, read backwards, is the finder's own", () => {
  for (const [repair, condition] of Object.entries(REPAIR_CONDITION)) assert.equal(REPAIR_OF_CONDITION[condition], repair);
  assert.equal(Object.keys(REPAIR_OF_CONDITION).length, Object.keys(REPAIR_CONDITION).length);
});

test("a mark naming one of the three repairs is kept as it is; no mark is no mark", () => {
  for (const repair of ["light", "medium", "heavy"] as const) assert.deepEqual(keptNoPhotos({ repair }, "renovated"), { repair });
  assert.equal(keptNoPhotos(undefined, "dated"), undefined);
  assert.equal(keptNoPhotos(null, "dated"), undefined);
  assert.equal(isFinderRepair("Medium"), false);
});

test("a mark of any other shape is never dropped: it is kept as the repair its house's condition stands for, else medium", () => {
  const crafted: unknown[] = [{ repair: "x" }, { repair: "MEDIUM" }, true, false, 0, "x", {}, [], { repair: { evil: 1 } }];
  for (const mark of crafted) {
    assert.deepEqual(keptNoPhotos(mark, "distressed"), { repair: "heavy" }, JSON.stringify(mark));
    assert.deepEqual(keptNoPhotos(mark, "average"), { repair: "light" }, JSON.stringify(mark));
    assert.deepEqual(keptNoPhotos(mark, "renovated"), { repair: "medium" }, JSON.stringify(mark));
    assert.deepEqual(keptNoPhotos(mark, undefined), { repair: "medium" }, JSON.stringify(mark));
  }
  // A condition that is a name on every object is not read as one.
  for (const condition of ["__proto__", "constructor", "toString"]) assert.deepEqual(keptNoPhotos(true, condition), { repair: "medium" });
});

test("the gate counts a mark of any shape: never a GO", () => {
  for (const mark of [{ repair: "medium" }, { repair: "x" }, true, "x", {}]) {
    const reasons = photoReasons({ noPhotos: mark as never, subject: { condition: "dated" } });
    assert.deepEqual(reasons.map((r) => r.code), ["NO_PHOTOS"], JSON.stringify(mark));
    assert.match(reasons[0].message, /your medium repair choice/);
  }
  assert.deepEqual(photoReasons({ subject: { condition: "dated" } }), []);
  assert.deepEqual(photoReasons(null), []);
});

test("what the screen says of a repair never throws on a value it does not know", () => {
  assert.equal(noPhotosNote("x" as never), "No photos read: the work is your repair choice from the deal finder, not read from the house.");
  assert.equal(repairWords("x" as never), "the repair you chose");
  assert.equal(repairWords(undefined as never), "the repair you chose");
});
