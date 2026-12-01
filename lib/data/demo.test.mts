import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEMO_LIST_WHERE_REAL, DEMO_WARNING, NO_SALES_NOTE, REAL_NOTE, UNTESTED_WARNING, isDemoProvider, isNoSalesProvider, isUntestedProvider, providerToSave } from "./demo.ts";

test("the action that saves a deal asks the rule what it may be saved as, and stores that and nothing the browser said", () => {
  // The action itself needs a signed-in person and a database, so it is read, not run: a tripwire for the day
  // somebody stores `payload.provider`, or drops the rule. Since 2026-12-01 its body is lib/api/save-deal.ts storeDeal,
  // which the analysis also uses to keep a free report by itself: one path, so both keep every rule below.
  const action = readFileSync(new URL("../../app/app/deals/actions.ts", import.meta.url), "utf8");
  assert.match(action, /const \{ userId \} = await auth\(\);\n\s+if \(!userId\) return \{ ok: false, error: "Sign in to save deals\." \};\n\s+return storeDeal\(userId, payload, scenario\);/);
  const route = readFileSync(new URL("../../app/api/v1/analyze/route.ts", import.meta.url), "utf8");
  assert.match(route, /keepFree: \(userId, payload, runId\) => storeDeal\(userId, payload, undefined, \{ freeRun: runId \}\),/);
  const source = readFileSync(new URL("../api/save-deal.ts", import.meta.url), "utf8");
  // The result is worked out here: a report as sent, or (no sold prices) the one the engine works from the saved base
  // and the person's resale value, never a report a browser sent for it (lib/deals.ts dealReport).
  assert.match(source, /const sent = dealReport\(payload\?\.noSales \? \{ \.\.\.payload, provider: "none" \} : payload\);/);
  // Before anything is read from it, a report the browser sent is put through the store rule (lib/deals.ts
  // reportToStore): its deal worked out again (else refused), the gate again on real sold prices, and a GO only where
  // the analysis' seal on it checks out for this person (lib/api/result-seal.ts). The seal is checked on every result
  // on real sold prices, whatever its verdict: one that does not check out is marked, and never a GO when worked again.
  assert.match(source, /const realDataOn = rentcastFromEnv\(\) !== null;\n\s+let storedReport = sent\.report;\n\s+if \(!sent\.own\) \{\n\s+const real = realDataOn && payload\.provider === "rentcast";\n\s+const sealed = real \? await sealedFor\(userId, sent\.report, payload\.seal\) : false;\n\s+const check = reportToStore\(sent\.report, \{ real, sealed \}\);\n\s+if \(!check\.ok\) return \{ ok: false, error: check\.error \};\n\s+storedReport = check\.report;\n\s+\}\n\s+const worked = \{ \.\.\.sent, report: storedReport \};\n\s+const \{ report \} = worked;\n\s+const deal = report\.deal;/);
  assert.match(source, /const provider = providerToSave\(worked\.own \? "none" : payload\.provider, deal\.verdict, realDataOn\);\s+if \(provider === null \|\| \(worked\.own \? provider !== "none" : provider === "none"\)\) return \{ ok: false,/);
  // Nothing after the gate reads the report as the browser sent it.
  assert.doesNotMatch(source.slice(source.indexOf("const worked = { ...sent, report: storedReport };")), /sent\.report/);
  // The seal is checked, not kept.
  assert.match(source, /seal: _seal, \.\.\.noPictures \} = rest;/);
  // The row it writes (lib/api/deal-row.ts writes it as given, in one transaction).
  const create = source.slice(source.indexOf("    row: {"), source.lastIndexOf("if (!kept.ok)"));
  assert.ok(create.length > 100, "the row storeDeal writes");
  const rowWriter = readFileSync(new URL("../api/deal-row.ts", import.meta.url), "utf8");
  assert.match(rowWriter, /tx\.deal\.create\(\{ data: \{ userId: q\.userId, \.\.\.q\.row \}/);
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

test("a result with no sold prices behind it is saved as that only where real data is connected, and never as a bare GO", () => {
  assert.deepEqual([providerToSave("none", "WORKS", true), providerToSave("none", "TIGHT", true), providerToSave("none", "NEEDS RESALE", true), providerToSave("none", "GO", true)], ["none", "none", "none", null]);
  // A deployment with no data provider has nothing but the demo: whatever a browser claims is a demo there.
  assert.equal(providerToSave("none", "CHECK FIRST", false), "synthetic");
});

test("what the notes say: nothing about an accuracy test or a GO withheld on a result, and nothing called a demo where no sold prices were found", () => {
  // A result on real sold prices carries no note of its own (2026-11-30, "Confidence per house"): what is left is the
  // line over a list and what "est." means.
  assert.deepEqual(Object.keys(REAL_NOTE).sort(), ["list", "mark"]);
  assert.equal(REAL_NOTE.list, "Deals marked est. are estimates from real sold prices. Each one says how solid its own comparable sales are.");
  // What the API sends and an export says: an estimate, what it rests on, and what weak comparable sales change.
  assert.match(UNTESTED_WARNING.analysis, /^An estimate from real sold prices near this house\. /);
  assert.match(UNTESTED_WARNING.analysis, /has not been measured against completed flips yet/);
  assert.match(UNTESTED_WARNING.analysis, /where they are weak, the offer and the profit are worked from no more than the low end of the resale range, and where the numbers still work the verdict says CHECK THE COMPS, not GO\.$/);
  for (const text of [...Object.values(REAL_NOTE), ...Object.values(UNTESTED_WARNING)]) assert.doesNotMatch(text, /never a GO|no result is a GO|is not a GO|accuracy test|accuracy-tested|CHECK FIRST|in this area yet/i, text);
  for (const text of [...Object.values(REAL_NOTE), ...Object.values(NO_SALES_NOTE)]) assert.doesNotMatch(text, /demo|UNTESTED/i, text);
  assert.match(NO_SALES_NOTE.analysis, /nothing here is made up in their place/);
  assert.match(NO_SALES_NOTE.analysis, /This run counted as a full analysis: the photos were read\.$/);
  // Deals saved earlier on made-up sales keep their mark, and are told how to be replaced.
  assert.match(DEMO_WARNING.list, /^Demo numbers\. Deals marked DEMO were worked out from made-up sales/);
  // That a new analysis gives a real result is said apart, and only where real sold prices are connected
  // (components/ui/demo.tsx DemoBanner realDataOn): a deployment with none has nothing real to give.
  assert.doesNotMatch(DEMO_WARNING.list, /no longer|new analysis|replace/);
  assert.equal(DEMO_LIST_WHERE_REAL, "A new analysis of the same house gives a real result: RenoFlip no longer fills in made-up sales.");
});

test("nothing can be saved that would be shown without saying what it rests on; a GO on real sold prices is the gate's to give, not this rule's", () => {
  const claims = ["rentcast", "synthetic", "caller", "RentCast", "tested", "none", "", null, undefined, 7, { name: "rentcast" }];
  const verdicts = ["GO", "TIGHT", "PASS", "CHECK THE COMPS", "WORKS", "CHECK FIRST"];
  for (const realDataOn of [true, false]) {
    for (const claimed of claims) {
      for (const verdict of verdicts) {
        const saved = providerToSave(claimed, verdict, realDataOn);
        const what = `${JSON.stringify(claimed)} / ${verdict} / real data ${realDataOn ? "on" : "off"}`;
        if (saved === null) {
          // Refused: only a bare GO that says it has no sold prices behind it (the engine never words one so).
          assert.deepEqual([realDataOn, claimed, verdict], [true, "none", "GO"], what);
          continue;
        }
        // Whatever is saved is one of the three kinds every screen tells apart: a demo, real sold prices, none.
        assert.equal([isDemoProvider(saved), isUntestedProvider(saved), isNoSalesProvider(saved)].filter(Boolean).length, 1, what);
        // Without real data connected, everything is a demo, whatever the browser says.
        if (!realDataOn) assert.equal(saved, "synthetic", what);
        // With it, only the two real kinds are kept as claimed; anything else is a demo.
        else assert.equal(saved, claimed === "rentcast" ? "rentcast" : claimed === "none" ? "none" : "synthetic", what);
      }
    }
  }
  // A GO on real sold prices is kept as real sold prices: whether it may BE a GO was decided before this rule is
  // asked, by the gate, on the report's own comparable sales (the action's test above; lib/engine/gate.ts gatedToStore).
  assert.equal(providerToSave("rentcast", "GO", true), "rentcast");
  assert.equal(providerToSave("rentcast", "CHECK THE COMPS", true), "rentcast");
  assert.equal(providerToSave("rentcast", "PASS", true), "rentcast");
  // A source no screen marks ("caller": the numbers-only route with a caller's own sales) is saved as a demo.
  assert.equal(providerToSave("caller", "GO", true), "synthetic");
});
