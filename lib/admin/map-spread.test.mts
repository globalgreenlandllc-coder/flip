import { test } from "node:test";
import assert from "node:assert/strict";
import { spreadOffset } from "./map-spread.ts";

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
