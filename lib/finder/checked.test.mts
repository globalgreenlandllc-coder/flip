import { test } from "node:test";
import assert from "node:assert/strict";
import { keepEarlierChecks } from "./checked.ts";
import type { CheckedHome, FoundHome } from "../data/deal-finder.ts";

/** A home of a search, as the answer lists it: only what the merge reads. */
const home = (id: string, checked?: CheckedHome): FoundHome => ({ listing: { id } as FoundHome["listing"], screen: { heat: "check" } as FoundHome["screen"], ...(checked ? { checked } : {}) });
const ok = (profit: number): CheckedHome => ({ status: "ok", screen: { heat: "cold", profit } as CheckedHome["screen"] });
const ids = (homes: FoundHome[]) => homes.map((h) => `${h.listing.id}:${h.checked?.status ?? "-"}`);

test("a home checked by the first press stays checked after the second: 2 hot and 4 to check the comps, five a press", () => {
  // Press 1 asked about a..e; f was left for press 2.
  const afterFirst = { homes: ["a", "b", "c", "d", "e"].map((id, i) => home(id, ok(-i))).concat(home("f")) };
  // Press 2's answer: the whole search again, with only f looked at.
  const second = { homes: ["a", "b", "c", "d", "e"].map((id) => home(id)).concat(home("f", ok(-100))), lookups: null };
  const merged = keepEarlierChecks(second, afterFirst, ["f"]);
  assert.deepEqual(ids(merged.homes), ["a:ok", "b:ok", "c:ok", "d:ok", "e:ok", "f:ok"]);
  // The earlier closer looks are the earlier ones, untouched; the new one is the new one.
  assert.equal(merged.homes[2].checked, afterFirst.homes[2].checked);
  assert.equal(merged.homes[5].checked!.screen!.profit, -100);
  // Nothing is left to offer again: every home has had its closer look.
  assert.equal(merged.homes.filter((h) => h.checked?.status !== "ok").length, 0);
  // What else the answer says is the new answer's; the answers given are not changed.
  assert.equal(merged.lookups, null);
  assert.deepEqual(ids(second.homes), ["a:-", "b:-", "c:-", "d:-", "e:-", "f:ok"]);
});

test("what a press asked about is taken as it came back, even where an earlier closer look said otherwise", () => {
  const before = { homes: [home("a", ok(5)), home("b", { status: "skipped", message: "Not reached this time. Check it again." })] };
  const next = { homes: [home("a", { status: "demo", message: "Real sold prices could not be had for this home." }), home("b", ok(7))] };
  const merged = keepEarlierChecks(next, before, ["a", "b"]);
  assert.deepEqual(ids(merged.homes), ["a:demo", "b:ok"]);
});

test("only a closer look that got through is kept: a skipped or demo one is offered again", () => {
  const before = { homes: [home("a", { status: "skipped", message: "Not reached this time. Check it again." }), home("b", { status: "demo", message: "no data" }), home("c", ok(1))] };
  const next = { homes: [home("a"), home("b"), home("c"), home("d", ok(2))] };
  const merged = keepEarlierChecks(next, before, ["d"]);
  assert.deepEqual(ids(merged.homes), ["a:-", "b:-", "c:ok", "d:ok"]);
});

test("a home no longer in the search is not brought back; with nothing earlier, the answer is the new one as it is", () => {
  const before = { homes: [home("gone", ok(1)), home("a", ok(2))] };
  const next = { homes: [home("a"), home("b")] };
  assert.deepEqual(ids(keepEarlierChecks(next, before, ["b"]).homes), ["a:ok", "b:-"]);
  assert.equal(keepEarlierChecks(next, null, ["b"]), next);
  assert.equal(keepEarlierChecks(next, { homes: [home("a"), home("b")] }, ["b"]), next);
});

test("a home told it is past what its ZIP code lets be checked stays told so on the next press, and is asked again only when the press names it", () => {
  const limit: CheckedHome = { status: "limit", message: "The 5 homes you can check in ZIP code 98000 are used. A full analysis of this home is separate." };
  const before = { homes: [home("a", ok(1)), home("b", limit), home("c")] };
  // The next press asked about c only: b keeps its word, and is not offered as new.
  const merged = keepEarlierChecks({ homes: [home("a"), home("b"), home("c", limit)] }, before, ["c"]);
  assert.deepEqual(ids(merged.homes), ["a:ok", "b:limit", "c:limit"]);
  assert.equal(merged.homes[1].checked, limit);
  // Asked about again (a place was given back): what comes back is taken as it is.
  assert.deepEqual(ids(keepEarlierChecks({ homes: [home("a"), home("b", ok(3)), home("c")] }, merged, ["b"]).homes), ["a:ok", "b:ok", "c:limit"]);
});
