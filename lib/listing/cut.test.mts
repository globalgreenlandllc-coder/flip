import { test } from "node:test";
import assert from "node:assert/strict";
import { cutText } from "./cut.ts";

const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test("a cut never splits a character: an emoji at the edge goes whole, and JSON never gets a lone half", () => {
  const house = "Sunny 🏡 home";
  // "Sunny " is 6 units, the house is 2: cut after 7 units, .slice() would keep half of it.
  assert.equal(house.slice(0, 7).length, 7);
  assert.ok(lone.test(house.slice(0, 7)));
  assert.match(JSON.stringify(house.slice(0, 7)), /\\ud83c"$/);
  assert.equal(cutText(house, 7), "Sunny ");
  assert.ok(!lone.test(cutText(house, 7)));
  assert.doesNotMatch(JSON.stringify(cutText(house, 7)), /\\ud[89a-f]/);
  // A cut that falls after the whole emoji keeps it.
  assert.equal(cutText(house, 8), "Sunny 🏡");
  // Anywhere else it is .slice() itself.
  for (const [text, most] of [["plain words", 5], ["plain", 50], ["", 3], ["ab🏡cd", 2], ["ab🏡cd", 4], ["ab🏡cd", 6]] as const) {
    if (!(text.length > most && text.charCodeAt(most - 1) >= 0xd800 && text.charCodeAt(most - 1) <= 0xdbff)) assert.equal(cutText(text, most), text.slice(0, most), `${text} ${most}`);
  }
  assert.equal(cutText("anything", 0), "");
});

test("whatever the text and the length, a cut is never longer than asked and never leaves half a character", () => {
  const parts = ["a", "é", "🏡", "👨‍👩‍👧", "𝔸", " ", "́", "中"];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
  for (let i = 0; i < 3_000; i++) {
    const text = Array.from({ length: next() % 30 }, () => parts[next() % parts.length]).join("");
    const most = next() % 40;
    const cut = cutText(text, most);
    assert.ok(cut.length <= most, `${JSON.stringify(text)} ${most}`);
    assert.ok(text.startsWith(cut));
    assert.ok(!lone.test(cut), `${JSON.stringify(text)} ${most}`);
    // At most one unit shorter than .slice(): only the half of a pair goes.
    assert.ok(cut.length >= Math.min(text.length, most) - 1);
  }
});
