/** Why a full analysis gave no result: every code has its words for an admin, and none of them is the person's own text. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RUN_WHYS, isRunWhy, whyHelp, whyWords } from "./why.ts";

test("every reason has its words, with the listing site where there is one", () => {
  for (const why of RUN_WHYS) {
    const words = whyWords(why, "zillow.com");
    assert.ok(words.length > 10 && !/undefined|null/.test(words), why);
    assert.ok(whyWords(why, null).length > 10, why);
  }
  assert.equal(whyWords("blocked-not-found", "zillow.com"), "zillow.com would not let RenoFlip read the listing page, and the home was not found on the sites RenoFlip can read");
  assert.equal(whyWords("blocked-no-address", null), "The listing site would not let RenoFlip read the listing page, and the link does not say the home's address, so it could not be looked for elsewhere");
  assert.equal(new Set(RUN_WHYS).size, RUN_WHYS.length);
});

test("only the codes are reasons: anything else kept in their place is not shown as one", () => {
  assert.equal(isRunWhy("blocked-not-found"), true);
  for (const not of ["", "blocked", "Blocked-not-found", "no-price ", "<b>", 5, null, undefined]) assert.equal(isRunWhy(not), false);
});

test("what would help is said for the reasons someone can act on", () => {
  assert.match(whyHelp("blocked-not-found") ?? "", /browser button/);
  assert.match(whyHelp("blocked-no-address") ?? "", /browser button/);
  assert.match(whyHelp("ai-no-answer") ?? "", /ours to look at/);
  assert.equal(whyHelp("no-price"), null);
});
