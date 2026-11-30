import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEMO_WARNING, NO_SALES_NOTE, REAL_NOTE, UNTESTED_WARNING, isDemoProvider, isNoSalesProvider, isUntestedProvider, providerToSave } from "./demo.ts";

test("the action that saves a deal asks the rule what it may be saved as, and stores that and nothing the browser said", () => {
  // The action itself needs a signed-in person and a database, so it is read, not run: a tripwire for the day
  // somebody stores `payload.provider`, or drops the rule.
  const source = readFileSync(new URL("../../app/app/deals/actions.ts", import.meta.url), "utf8");
  // The result is worked out here: a report as sent, or (no sold prices) the one the engine works from the saved base
  // and the person's resale value, never a report a browser sent for it (lib/deals.ts dealReport).
  assert.match(source, /const worked = dealReport\(payload\?\.noSales \? \{ \.\.\.payload, provider: "none" \} : payload\);/);
  assert.match(source, /const provider = providerToSave\(worked\.own \? "none" : payload\.provider, deal\.verdict, rentcastFromEnv\(\) !== null\);\s+if \(provider === null \|\| \(worked\.own \? provider !== "none" : provider === "none"\)\) return \{ ok: false,/);
  const create = source.slice(source.indexOf("db.deal.create("), source.indexOf("revalidatePath("));
  assert.match(create, /\n\s+provider,\n/);
  assert.doesNotMatch(create, /provider:/);
  // The verdict stored is the one the rule saw (or, with no resale value yet, that there is none).
  assert.match(create, /verdict: columns\.verdict,/);
  assert.match(source, /const columns = waiting \? \{ askingPrice: deal\.purchasePrice, verdict: NEEDS_RESALE, arv: 0, maxOffer: 0, profit: 0 \} : dealColumns\(report\);/);
  // The resale kept is the one the deal was worked out on (lib/deals.ts dealColumns), not the comps' value (2026-11-28).
  assert.match(create, /arv: columns\.arv,/);
  assert.doesNotMatch(create, /arv: report\.arv\.point/);
  // A deal with no sold prices behind it never stores a report: its base and the number only.
  assert.match(source, /\? \{ noSales: \{ why: [^\n]+base: worked\.own\.base \}, [^\n]+\}\n\s+: \{ report \};/);
});

test("every result is told apart: made-up data is a demo, real sold prices an untested estimate, none at all neither, and one that does not say is a demo", () => {
  assert.deepEqual([isDemoProvider("synthetic"), isDemoProvider(null), isDemoProvider(undefined), isDemoProvider(""), isDemoProvider("rentcast"), isDemoProvider("none")], [true, true, true, true, false, false]);
  assert.deepEqual([isUntestedProvider("rentcast"), isUntestedProvider("synthetic"), isUntestedProvider(null), isUntestedProvider("caller"), isUntestedProvider("none")], [true, false, false, false, false]);
  assert.deepEqual([isNoSalesProvider("none"), isNoSalesProvider("rentcast"), isNoSalesProvider("synthetic"), isNoSalesProvider(null)], [true, false, false, false]);
});

test("a result with no sold prices behind it is saved as that only where real data is connected, and never as a GO", () => {
  assert.deepEqual([providerToSave("none", "CHECK FIRST", true), providerToSave("none", "TIGHT", true), providerToSave("none", "NEEDS RESALE", true), providerToSave("none", "GO", true)], ["none", "none", "none", null]);
  // A deployment with no data provider has nothing but the demo: whatever a browser claims is a demo there.
  assert.equal(providerToSave("none", "CHECK FIRST", false), "synthetic");
});

test("what the notes say: the owner's line for real sold prices, and nothing called a demo where no sold prices were found", () => {
  assert.equal(REAL_NOTE.analysis, "Estimate from real sold prices near this house. Check the comps before you offer.");
  assert.match(UNTESTED_WARNING.analysis, /^Estimate from real sold prices near this house; check the comps before you offer\./);
  assert.match(UNTESTED_WARNING.analysis, /no result is a GO until the area passes its accuracy test\.$/);
  for (const text of [...Object.values(REAL_NOTE), ...Object.values(NO_SALES_NOTE)]) assert.doesNotMatch(text, /demo|UNTESTED/i, text);
  assert.match(NO_SALES_NOTE.analysis, /nothing here is made up in their place/);
  assert.match(NO_SALES_NOTE.analysis, /This analysis counted toward your month: the photos were read\.$/);
  // Deals saved earlier on made-up sales keep their mark, and are told how to be replaced.
  assert.match(DEMO_WARNING.list, /^Demo numbers\. Deals marked DEMO were worked out from made-up sales.+Analyze the same house again to replace them/);
});

test("nothing can be saved that would be shown as a verdict with no mark on it, or as a GO on real sold prices", () => {
  const claims = ["rentcast", "synthetic", "caller", "RentCast", "tested", "", null, undefined, 7, { name: "rentcast" }];
  const verdicts = ["GO", "TIGHT", "PASS", "CHECK FIRST"];
  for (const realDataOn of [true, false]) {
    for (const claimed of claims) {
      for (const verdict of verdicts) {
        const saved = providerToSave(claimed, verdict, realDataOn);
        const what = `${JSON.stringify(claimed)} / ${verdict} / real data ${realDataOn ? "on" : "off"}`;
        if (saved === null) {
          // Refused: only a GO that says it was built on real sold prices.
          assert.deepEqual([realDataOn, claimed, verdict], [true, "rentcast", "GO"], what);
          continue;
        }
        // Whatever is saved is one of the two kinds every screen marks.
        assert.ok(isDemoProvider(saved) !== isUntestedProvider(saved), what);
        assert.ok(!(isUntestedProvider(saved) && verdict === "GO"), what);
        // Without real data connected, everything is a demo, whatever the browser says.
        if (!realDataOn) assert.equal(saved, "synthetic", what);
      }
    }
  }
  assert.equal(providerToSave("rentcast", "CHECK FIRST", true), "rentcast");
  assert.equal(providerToSave("rentcast", "PASS", true), "rentcast");
  // A source no screen marks ("caller": the numbers-only route with a caller's own sales) is saved as a demo.
  assert.equal(providerToSave("caller", "GO", true), "synthetic");
});
