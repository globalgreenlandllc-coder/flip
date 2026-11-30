import { test } from "node:test";
import assert from "node:assert/strict";
import { typedZips } from "./zips.ts";
import { MAX_ZIPS, zipsFromParams } from "./start.ts";

test("ZIP codes typed on Home: commas, spaces, or run together as a number pad leaves them", () => {
  assert.deepEqual(typedZips("98103, 98117"), { zips: ["98103", "98117"], bad: [] });
  assert.deepEqual(typedZips("98103 98117;98115"), { zips: ["98103", "98117", "98115"], bad: [] });
  // A phone's number pad has no comma: two codes typed in a row are two codes.
  assert.deepEqual(typedZips("9810398117"), { zips: ["98103", "98117"], bad: [] });
  // The same code twice is one.
  assert.deepEqual(typedZips("98103, 98103"), { zips: ["98103"], bad: [] });
  // What is not a ZIP code is said, not dropped silently, and nothing else gets into the link.
  assert.deepEqual(typedZips("9810, 98117"), { zips: ["98117"], bad: ["9810"] });
  assert.deepEqual(typedZips("Seattle"), { zips: [], bad: [] });
  assert.deepEqual(typedZips(""), { zips: [], bad: [] });
  // A ZIP+4 is its ZIP code.
  assert.deepEqual(typedZips("98103-1234, 98117"), { zips: ["98103", "98117"], bad: [] });
});

test("never more than the deal finder takes, and what Home sends is what Find deals reads", () => {
  const six = typedZips("98101 98102 98103 98104 98105 98106");
  assert.equal(six.zips.length, MAX_ZIPS);
  assert.deepEqual(six.zips, ["98101", "98102", "98103", "98104", "98105"]);
  // Home opens /app/find?zips=<these, comma-separated>: the finder's own reader gives the same codes back.
  assert.equal(zipsFromParams({ zips: six.zips.join(",") }), six.zips.join(", "));
  assert.equal(zipsFromParams({ zips: typedZips("9810398117").zips.join(",") }), "98103, 98117");
});
