import { test } from "node:test";
import assert from "node:assert/strict";
import { SETUP_NAME_MAX, cleanName, defaultSetups, listAgainstTyped, readSetup, readSetups, sameSearch, sameZips, searchOf, setupsFromStored } from "./setups.ts";
import { typedZips } from "./zips.ts";

const ONE = { name: "Low budget", price: [150_000, 400_000], targetProfit: 50_000, repair: "light", propertyType: "Single Family" };
const doc = (over: Record<string, unknown> = {}, setups: unknown[] = [ONE, { ...ONE, name: "Middle", price: [300_000, 550_000] }, { ...ONE, name: "", repair: "heavy", propertyType: "Condo" }]) => ({ zips: ["98000"], active: 1, setups, ...over });

test("setups: everyone starts with three, each the form as it always began, on their own target", () => {
  const start = defaultSetups(72_400.4);
  assert.deepEqual([start.zips, start.active, start.setups.length], [[], 0, 3]);
  assert.deepEqual(start.setups.map((s) => [s.name, s.price, s.targetProfit, s.repair, s.propertyType]), [1, 2, 3].map((n) => [`Setup ${n}`, [150_000, 600_000], 72_400, "medium", "Single Family"]));
  // A target that could not be searched with is not started on.
  assert.deepEqual([defaultSetups(500).setups[0].targetProfit, defaultSetups(Number.NaN).setups[2].targetProfit], [60_000, 60_000]);
});

test("setups: what is sent is read field by field, with a search's own limits, and the first problem is said in words", () => {
  const read = readSetups(doc());
  assert.ok(read.ok);
  assert.deepEqual([read.setups.zips, read.setups.active], [["98000"], 1]);
  // A setup with no name has its slot's; the numbers are whole.
  assert.deepEqual(read.setups.setups.map((s) => s.name), ["Low budget", "Middle", "Setup 3"]);
  assert.deepEqual(read.setups.setups[2], { name: "Setup 3", price: [150_000, 400_000], targetProfit: 50_000, repair: "heavy", propertyType: "Condo" });

  const problem = (setups: unknown[], over: Record<string, unknown> = {}) => {
    const r = readSetups(doc(over, setups));
    return r.ok ? null : r.error;
  };
  assert.equal(problem([ONE, ONE]), "There are 3 setups.");
  assert.equal(problem([ONE, ONE, ONE, ONE]), "There are 3 setups.");
  assert.equal(problem([ONE, "x", ONE]), "Setup 2 could not be read.");
  assert.equal(problem([ONE, { ...ONE, price: [400_000, 150_000] }, ONE]), "Low budget: the lowest price is above the highest.");
  assert.equal(problem([{ ...ONE, price: ["150000", 400_000] }, ONE, ONE]), "Low budget: type the prices as numbers.");
  assert.equal(problem([{ ...ONE, price: [0, 25_000_000] }, ONE, ONE]), "Low budget: type the prices as numbers.");
  assert.equal(problem([{ ...ONE, targetProfit: 500 }, ONE, ONE]), "Low budget: the profit you want must be at least $1,000.");
  assert.equal(problem([{ ...ONE, repair: "gut" }, ONE, ONE]), "Low budget: the repair is light, medium or heavy.");
  assert.equal(problem([{ ...ONE, propertyType: "Castle" }, ONE, ONE]), "Low budget: the kind of home is one of: Single Family, Townhouse, Condo.");
  for (const junk of [null, "x", [], 7]) assert.deepEqual(readSetups(junk), { ok: false, error: "The setups could not be read." });
});

test("setups: a name is one line of at most 24 characters; ZIP codes that are not ZIP codes, and a setup that is not there, are dropped", () => {
  assert.equal(cleanName("  High   profit\n strategy  ", 0), "High profit strategy");
  assert.equal(cleanName("x".repeat(60), 0).length, SETUP_NAME_MAX);
  assert.deepEqual([cleanName("   ", 1), cleanName(undefined, 2), cleanName(42, 0)], ["Setup 2", "Setup 3", "Setup 1"]);
  const read = readSetups(doc({ zips: ["98000", "9800", "98000", "<script>", 98001, "98002", "98003", "98004", "98005", "98006"], active: 7 }));
  assert.ok(read.ok);
  assert.deepEqual([read.setups.zips, read.setups.active], [["98000", "98002", "98003", "98004", "98005"], 0]);
});

test("setups: what was kept is read back; nothing kept, or a document that cannot be read, is the starting three", () => {
  const kept = setupsFromStored(JSON.stringify(doc()), 60_000);
  assert.deepEqual([kept.saved, kept.setups.setups[0].name, kept.setups.active], [true, "Low budget", 1]);
  for (const text of [null, "", "not json", JSON.stringify({ setups: [ONE] })]) {
    const none = setupsFromStored(text, 80_000);
    assert.deepEqual([none.saved, none.setups.setups.map((s) => s.targetProfit)], [false, [80_000, 80_000, 80_000]]);
  }
});

test("setups: a setup is a search of the ZIP codes typed, and two searches are the same when every number and the ZIP codes are", () => {
  const read = readSetups(doc());
  assert.ok(read.ok);
  const a = searchOf(["98000", "98001"], read.setups.setups[0]);
  assert.deepEqual(a, { zips: ["98000", "98001"], price: [150_000, 400_000], targetProfit: 50_000, repair: "light", propertyType: "Single Family" });
  assert.equal(sameSearch(a, { ...a, zips: ["98001", "98000"] }), true);
  for (const other of [{ ...a, zips: ["98000"] }, { ...a, zips: ["98000", "98002"] }, { ...a, price: [150_000, 400_001] as [number, number] }, { ...a, targetProfit: 50_001 }, { ...a, repair: "medium" as const }, { ...a, propertyType: "Condo" as const }]) assert.equal(sameSearch(a, other), false);
});

test("setups: a list of homes is the result of its own ZIP codes only: a complete ZIP code that is not the list's, and it is not shown (2026-12-03)", () => {
  const against = (list: string[], field: string) => listAgainstTyped(list, typedZips(field, 5));
  const two = ["98000", "98001"];
  // same: the list's ZIP codes, a complete set, however they are typed (another order, run together, ZIP+4, twice).
  for (const field of ["98000, 98001", "98001 98000", "9800198000", "98000-1234; 98001", "98000, 98001, 98000", " 98000,98001, "]) assert.equal(against(two, field), "same", field);
  // other: a complete set that is not the list's (another code, one more, one fewer, one swapped).
  for (const field of ["98005", "98000", "98000, ", "98000, 98001, 98002", "98001, 98002", "9800098005"]) assert.equal(against(two, field), "other", field);
  assert.equal(against(["98000"], "98005"), "other");
  // unfinished: not a set to search as it stands, but a complete code the list does not have is already there.
  for (const field of ["98005, 9", "98005, 98007, 980", "98106 Seattle", "Seattle 98106", "98106, 9811", "98000, 98001, 98002, 9", "98005-12 98007"]) assert.equal(against(two, field), "unfinished", field);
  // …more codes than a search takes always hold a foreign one, whichever five were kept: the list's own five first, too.
  const five = ["98000", "98001", "98002", "98003", "98004"];
  assert.equal(against(five, "98000, 98001, 98002, 98003, 98004, 98005"), "unfinished");
  assert.equal(against(five, "98005, 98000, 98001, 98002, 98003, 98004"), "unfinished");
  assert.equal(against(two, "98000 98001 98002 98003 98004 98005 98006"), "unfinished");
  assert.equal(against(five, "98000, 98001, 98002, 98003, 98004"), "same");
  // typing: nothing foreign yet (empty, a code half typed, a word, the list's own codes beside an unfinished one).
  for (const field of ["", "   ", "9", "9800", "980009", "Seattle", "98000, 9800", "98000, 98001, 9", "98000 Seattle", "98001, 98", "98000-12"]) assert.equal(against(two, field), "typing", field);
  // A list with no ZIP codes (never the case for a list that was read) has every complete code foreign.
  assert.deepEqual([against([], ""), against([], "9800"), against([], "98000"), against([], "98000, 9")], ["typing", "typing", "other", "unfinished"]);
});

test("setups: the same ZIP codes are the same set: whatever the order, and a code repeated does not count twice", () => {
  assert.deepEqual([sameZips([], []), sameZips(["98000"], ["98000"]), sameZips(["98000", "98001"], ["98001", "98000"]), sameZips(["98000", "98000"], ["98000"]), sameZips(["98000"], ["98000", "98000", "98000"])], [true, true, true, true, true]);
  assert.deepEqual([sameZips(["98000"], []), sameZips([], ["98000"]), sameZips(["98000"], ["98001"]), sameZips(["98000", "98001"], ["98000", "98002"]), sameZips(["98000"], ["98000", "98001"])], [false, false, false, false, false]);
  // Repeats on one side cannot stand in for a code that is missing (as many entries, not the same set).
  assert.deepEqual([sameZips(["98000", "98000"], ["98000", "98001"]), sameZips(["98000", "98001"], ["98001", "98001"])], [false, false]);
});

test("setups: one setup read by itself: as it would be kept, or nothing when its numbers cannot be kept as they stand", () => {
  assert.deepEqual(readSetup({ ...ONE, name: "  Low   budget " }, 0), { name: "Low budget", price: [150_000, 400_000], targetProfit: 50_000, repair: "light", propertyType: "Single Family" });
  // A number half typed (the page reads it as null), the lowest above the highest, a profit too small: not kept.
  for (const bad of [{ ...ONE, price: [null, 400_000] }, { ...ONE, price: [500_000, 400_000] }, { ...ONE, targetProfit: null }, { ...ONE, targetProfit: 999 }, { ...ONE, price: [0, 9_000] }, null, "x"]) assert.equal(readSetup(bad, 1), null);
});

test("setups: that the three were last side by side is kept, as a plain yes (the audit of 2026-12-02, RF-05)", () => {
  const side = readSetups(doc({ comparing: true }));
  assert.ok(side.ok && side.setups.comparing === true);
  for (const comparing of [false, "yes", 1, null, undefined]) {
    const read = readSetups(doc({ comparing }));
    assert.ok(read.ok && !("comparing" in read.setups));
  }
  assert.equal(setupsFromStored(JSON.stringify(doc({ comparing: true })), 60_000).setups.comparing, true);
});
