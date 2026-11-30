import { test } from "node:test";
import assert from "node:assert/strict";
import { typedZips } from "./zips.ts";
import { MAX_ZIPS, zipsFromParams } from "./start.ts";

test("ZIP codes typed on Home: commas, spaces, or run together as a number pad leaves them", () => {
  assert.deepEqual(typedZips("98103, 98117"), { zips: ["98103", "98117"], bad: [], more: 0 });
  assert.deepEqual(typedZips("98103 98117;98115"), { zips: ["98103", "98117", "98115"], bad: [], more: 0 });
  // A phone's number pad has no comma: two codes typed in a row are two codes.
  assert.deepEqual(typedZips("9810398117"), { zips: ["98103", "98117"], bad: [], more: 0 });
  // The same code twice is one.
  assert.deepEqual(typedZips("98103, 98103"), { zips: ["98103"], bad: [], more: 0 });
  // What is not a ZIP code is said, not dropped silently, and nothing else gets into the link.
  assert.deepEqual(typedZips("9810, 98117"), { zips: ["98117"], bad: ["9810"], more: 0 });
  // A word with no digits is not dropped silently either (the re-check of 2026-11-30: "98103 Seattle" searched 98103).
  assert.deepEqual(typedZips("Seattle"), { zips: [], bad: ["Seattle"], more: 0 });
  assert.deepEqual(typedZips("98103 Seattle"), { zips: ["98103"], bad: ["Seattle"], more: 0 });
  assert.deepEqual(typedZips("98103, WA 98117"), { zips: ["98103", "98117"], bad: ["WA"], more: 0 });
  // Slashes and semicolons separate codes; a full stop or brackets around one do not spoil it.
  assert.deepEqual(typedZips("98103/98117; (98115)."), { zips: ["98103", "98117", "98115"], bad: [], more: 0 });
  // Codes joined by a hyphen that is not a ZIP+4 are not a code.
  assert.deepEqual(typedZips("98103-98117"), { zips: [], bad: ["98103-98117"], more: 0 });
  assert.deepEqual(typedZips(""), { zips: [], bad: [], more: 0 });
  // A ZIP+4 is its ZIP code.
  assert.deepEqual(typedZips("98103-1234, 98117"), { zips: ["98103", "98117"], bad: [], more: 0 });
});

test("never more than the deal finder takes, and a sixth is counted, not dropped unsaid; what Home sends is what Find deals reads", () => {
  const six = typedZips("98101 98102 98103 98104 98105 98106");
  assert.equal(six.zips.length, MAX_ZIPS);
  assert.deepEqual(six.zips, ["98101", "98102", "98103", "98104", "98105"]);
  // The form says "up to 5": it does not search the first five as if they were all.
  assert.equal(six.more, 1);
  assert.equal(typedZips("981019810298103981049810598106 98107").more, 2);
  // A sixth that repeats one of the five is not a sixth.
  assert.equal(typedZips("98101 98102 98103 98104 98105 98101").more, 0);
  // Home opens /app/find?zips=<these, comma-separated>: the finder's own reader gives the same codes back.
  assert.equal(zipsFromParams({ zips: six.zips.join(",") }), six.zips.join(", "));
  assert.equal(zipsFromParams({ zips: typedZips("9810398117").zips.join(",") }), "98103, 98117");
});
