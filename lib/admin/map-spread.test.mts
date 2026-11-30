import { test } from "node:test";
import assert from "node:assert/strict";
import { groupWords, placeGroups, spreadOffset } from "./map-spread.ts";

const apart = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("visitors of one city are spread so each pin can be reached: none on top of another", () => {
  assert.deepEqual(spreadOffset(0, 1), [0, 0]);
  for (const n of [2, 3, 4, 5, 6, 7, 12, 30, 80, 300]) {
    const at = Array.from({ length: n }, (_, i) => spreadOffset(i, n));
    let nearest = Infinity;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) nearest = Math.min(nearest, apart(at[i], at[j]));
    // A pin is 16 pixels wide: at least most of each one is clear of its neighbours.
    assert.ok(nearest >= 14, `${n} pins: the nearest two are ${nearest.toFixed(1)} px apart`);
  }
});

test("a few stay close to the city; a crowd grows outwards slowly, and a visitor keeps their place as more arrive", () => {
  for (const n of [2, 3, 4, 5, 6]) for (let i = 0; i < n; i++) assert.ok(apart(spreadOffset(i, n), [0, 0]) <= 18, `${n} pins stay within 18 px`);
  // 80 visitors fit in a circle about as wide as a hand on a phone.
  assert.ok(Math.max(...Array.from({ length: 80 }, (_, i) => apart(spreadOffset(i, 80), [0, 0]))) < 125);
  // In a crowd, the i-th place does not depend on how many there are: nobody jumps when one more arrives.
  for (let i = 0; i < 7; i++) assert.deepEqual(spreadOffset(i, 7), spreadOffset(i, 40));
});

const at = (place: string, lat: number, lng: number, id = place) => ({ id, place, lat, lng });

test("pins on one spot are one group, by where they are, whatever the place is called", () => {
  const seattle = [at("Seattle, WA, US", 47.61, -122.33, "a"), at("Seattle, WA, US", 47.622, -122.341, "b"), at("Seattle, WA, US", 47.598, -122.318, "c")];
  // The server moves each visitor of a city a hair (up to 0.015 degrees): still one group.
  assert.deepEqual([...placeGroups(seattle).values()].map((g) => g.map((p) => p.id)), [["a", "b", "c"]]);
  // Two names on the same middle (the review of 2026-11-30: they stacked at 0 px): one group, called "around".
  const mixed = [at("Seattle, WA, US", 47.61, -122.33, "a"), at("King County, WA, US", 47.61, -122.33, "k"), at("Seattle, WA, US", 47.6, -122.34, "b")];
  const one = [...placeGroups(mixed).values()];
  assert.deepEqual(one.map((g) => g.map((p) => p.id)), [["a", "k", "b"]]);
  assert.equal(groupWords(one[0]), "around Seattle, WA, US");
  assert.equal(groupWords(seattle), "in Seattle, WA, US");
});

test("places apart are groups apart, even with one name; a group keeps its key while its first pin stays", () => {
  const two = [at("Springfield, US", 39.8, -89.65, "il"), at("Springfield, US", 37.21, -93.29, "mo"), at("Tacoma, WA, US", 47.25, -122.44, "t")];
  const groups = placeGroups(two);
  assert.equal(groups.size, 3);
  assert.equal(new Set(groups.keys()).size, 3);
  // Seattle and Tacoma are a third of a degree apart: never one group.
  assert.equal(placeGroups([at("Seattle, WA, US", 47.61, -122.33), at("Tacoma, WA, US", 47.25, -122.44)]).size, 2);
  // The key does not change when more visitors arrive after the first.
  const first = [...placeGroups([at("Boise, ID, US", 43.62, -116.2, "x")]).keys()][0];
  const later = [...placeGroups([at("Boise, ID, US", 43.62, -116.2, "x"), at("Boise, ID, US", 43.63, -116.21, "y")]).keys()][0];
  assert.equal(first, later);
  assert.deepEqual([...placeGroups([]).keys()], []);
});

test("a place name is only ever a word in a key or a label: nothing here makes markup of it", () => {
  const hostile = '<img src=x onerror="window.__ran = 1">';
  const groups = placeGroups([at(hostile, 1, 1, "a"), at(hostile, 1.01, 1.01, "b")]);
  assert.equal(groups.size, 1);
  assert.equal(groupWords([...groups.values()][0]), `in ${hostile}`);
});
