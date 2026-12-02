import { test } from "node:test";
import assert from "node:assert/strict";
import { narrativeShown, verdictShort, verdictWord } from "./verdict-words.ts";
import { evaluateDeal } from "./deal.ts";
import { DEFAULT_DEAL_TERMS } from "./defaults.ts";

test("a deal that loses money is shown as NO GO, never as PASS; the verdict kept with it is still the deal math's own", () => {
  // A price far above what the resale carries: the deal math's PASS.
  const deal = evaluateDeal(300_000, { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, rehab: 40_000 });
  assert.equal(deal.verdict, "PASS");
  assert.ok(deal.profit < 0);
  assert.deepEqual([verdictShort(deal.verdict), verdictWord(deal.verdict)], ["NO GO", "NO GO"]);
});

test("every other verdict is shown by its own name; WORKS says whose resale value on a badge of its own", () => {
  for (const v of ["GO", "TIGHT", "CHECK THE COMPS", "CHECK FIRST"]) assert.deepEqual([verdictShort(v), verdictWord(v)], [v, v]);
  assert.deepEqual([verdictShort("WORKS"), verdictWord("WORKS")], ["WORKS", "WORKS BY YOUR RESALE VALUE"]);
  // A verdict a later version might keep is shown as it is, not made into another.
  assert.deepEqual([verdictShort("SOMETHING NEW"), verdictWord("")], ["SOMETHING NEW", ""]);
});

test("the first line of the reasons names the verdict with the word shown, whenever it was written; nothing else is touched", () => {
  assert.equal(narrativeShown("VERDICT: PASS. Not a deal at $400,000."), "VERDICT: NO GO. Not a deal at $400,000.");
  assert.equal(narrativeShown("VERDICT: TIGHT. Offer $310,000 or walk."), "VERDICT: TIGHT. Offer $310,000 or walk.");
  // Only the verdict's own place: a sentence that says someone should pass on a deal, or a pass-through cost, stays.
  assert.equal(narrativeShown("At this price most buyers would PASS. VERDICT: PASS."), "At this price most buyers would PASS. VERDICT: PASS.");
  assert.equal(narrativeShown("VERDICT: PASSABLE."), "VERDICT: PASSABLE.");
});
