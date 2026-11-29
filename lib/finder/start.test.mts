import { test } from "node:test";
import assert from "node:assert/strict";
import { zipsFromParams } from "./start.ts";

test("zip codes handed to the finder in a link fill in the form: five-digit codes only, five at most", () => {
  assert.equal(zipsFromParams({ zips: "98103" }), "98103");
  assert.equal(zipsFromParams({ zips: "98103, 98117" }), "98103, 98117");
  assert.equal(zipsFromParams({ zips: " 98103;98117  98107 " }), "98103, 98117, 98107");
  // The same one twice is one; a sixth is left out.
  assert.equal(zipsFromParams({ zips: "98103,98103,98117" }), "98103, 98117");
  assert.equal(zipsFromParams({ zips: "98101,98102,98103,98104,98105,98106" }), "98101, 98102, 98103, 98104, 98105");
  // A link given twice: the first.
  assert.equal(zipsFromParams({ zips: ["98103", "98117"] }), "98103");
});

test("anything that is not a zip code never reaches the field", () => {
  assert.equal(zipsFromParams({}), "");
  assert.equal(zipsFromParams({ zips: "" }), "");
  assert.equal(zipsFromParams({ zips: "seattle" }), "");
  assert.equal(zipsFromParams({ zips: "9810, 981033, 98103-1234, <script>" }), "");
  assert.equal(zipsFromParams({ zips: "98103, <img src=x>, 98117" }), "98103, 98117");
  assert.equal(zipsFromParams({ zips: "98103 ".repeat(60) }), "");
  assert.equal(zipsFromParams({ zip: "98103" }), "");
});
