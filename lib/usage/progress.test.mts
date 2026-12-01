import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOK_WORDS, NOTHING_DONE, bestDeals, linkBoxNote, monthWords, needsALook, pathSteps, savedStanding, type DealFigures, type Done, type PathStep } from "./progress.ts";
import { DEFAULT_ADMIN_MONTHLY_ANALYSES, DEFAULT_LIMITS, MemoryUsageStore, limitsFor, limitsFromEnv, usageSummary } from "./limits.ts";
import { DEFAULT_PICTURE_LIMITS, allowanceOf, unreadAllowance } from "./pictures.ts";
import { dealStanding } from "../engine/deal-line.ts";

const done = (over: Partial<Done> = {}): Done => ({ ...NOTHING_DONE, ...over });
const states = (steps: PathStep[]) => steps.map((s) => `${s.n} ${s.state}`).join(", ");
const words = (steps: PathStep[]) => steps.map((s) => s.stateWords);
const step = (steps: PathStep[], key: PathStep["key"]) => steps.find((s) => s.key === key)!;

test("a new person: nothing is done, and step 1 says Start here", () => {
  const steps = pathSteps(done(), { latestDeal: null, pictures: true });
  assert.equal(steps.length, 4);
  assert.deepEqual(steps.map((s) => s.key), ["house", "line", "plan", "save"]);
  assert.equal(states(steps), "1 next, 2 later, 3 later, 4 later");
  assert.deepEqual(words(steps), ["Start here", "Later", "Later", "Later"]);
  // Nothing is claimed about them.
  assert.ok(steps.every((s) => s.note === null));
  // Step 1 is on the page itself; the others happen on a result, which a new person does not have yet.
  assert.equal(step(steps, "house").href, "#start");
  // "Start here" stands above the steps on the page: the link says where it goes, not "below".
  assert.equal(step(steps, "house").go, "Go to Start here");
  assert.equal(step(steps, "line").href, "/app/analyze");
  assert.equal(step(steps, "save").href, "/app/analyze");
});

test("someone who only searched Find deals has found a house to look at, and reading a deal line is next", () => {
  const steps = pathSteps(done({ searched: true }), { latestDeal: null, pictures: true });
  assert.equal(states(steps), "1 done, 2 next, 3 later, 4 later");
  assert.deepEqual(words(steps), ["Done", "Next", "Later", "Later"]);
  assert.equal(step(steps, "house").note, "You have searched Find deals.");
  assert.equal(step(steps, "house").go, "Start another house");
});

test("analysed but not saved: the house and the line are done, the plan is next, nothing is said to be saved", () => {
  const steps = pathSteps(done({ analysed: true }), { latestDeal: null, pictures: true });
  assert.equal(states(steps), "1 done, 2 done, 3 next, 4 later");
  assert.equal(step(steps, "house").note, "You have brought a house.");
  assert.equal(step(steps, "line").note, "It is at the top of every result.");
  assert.equal(step(steps, "save").note, null);
  // No saved deal to open: the plan and the save are on a result.
  assert.equal(step(steps, "plan").href, "/app/analyze");
  assert.equal(step(steps, "save").go, "Save is under every result");
});

test("saved: saving is done whatever came before, and the first step not done is the next one", () => {
  const steps = pathSteps(done({ analysed: true, saved: 1 }), { latestDeal: "deal_1", pictures: true });
  // Saved without tuning the plan: 1, 2 and 4 are done, 3 is next.
  assert.equal(states(steps), "1 done, 2 done, 3 next, 4 done");
  assert.equal(step(steps, "save").note, "1 deal saved. Save a second one to compare.");
  assert.equal(step(steps, "save").href, "/app/deals");
  // The steps that happen on a result open their latest saved deal.
  assert.equal(step(steps, "line").href, "/app/deals/deal_1");
  assert.equal(step(steps, "plan").href, "/app/deals/deal_1");
  assert.equal(step(steps, "line").note, "It is at the top of each saved deal.");
  // A saved deal is a house brought, even when the run that made it is no longer on record.
  assert.equal(states(pathSteps(done({ saved: 3 }), { latestDeal: "d", pictures: true })), "1 done, 2 done, 3 next, 4 done");
  assert.equal(step(pathSteps(done({ saved: 3 }), { latestDeal: "d", pictures: true }), "save").note, "3 deals saved.");
});

test("a saved scenario or a picture made is the plan tuned; all four done leaves no next step", () => {
  const scenario = pathSteps(done({ analysed: true, saved: 2, scenario: true }), { latestDeal: "d", pictures: true });
  assert.equal(states(scenario), "1 done, 2 done, 3 done, 4 done");
  assert.ok(scenario.every((s) => s.stateWords === "Done"));
  assert.equal(step(scenario, "plan").note, "You saved a scenario.");

  // A picture made on a result that was never saved: the plan step is done, saving is next.
  const pictured = pathSteps(done({ analysed: true, pictured: true }), { latestDeal: null, pictures: true });
  assert.equal(states(pictured), "1 done, 2 done, 3 done, 4 next");
  assert.equal(step(pictured, "plan").note, "You made a picture.");
  assert.equal(step(pictured, "plan").title, "Tune the plan and see it renovated");

  const both = pathSteps(done({ analysed: true, saved: 1, scenario: true, pictured: true }), { latestDeal: "d", pictures: true });
  assert.equal(step(both, "plan").note, "You saved a scenario and made a picture.");
});

test("where AI pictures are not set up, the plan step does not promise them and a picture does not count", () => {
  const steps = pathSteps(done({ analysed: true, pictured: true }), { latestDeal: null, pictures: false });
  assert.equal(step(steps, "plan").title, "Tune the plan");
  assert.doesNotMatch(step(steps, "plan").what, /picture/i);
  assert.equal(step(steps, "plan").state, "next");
  assert.equal(step(steps, "plan").note, null);
});

test("an admin's steps are anyone's: what they did, not who they are", () => {
  // The same data gives the same steps; being an admin changes the month (below), not the path.
  const a = pathSteps(done({ analysed: true, saved: 1 }), { latestDeal: "d", pictures: true });
  const b = pathSteps(done({ analysed: true, saved: 1 }), { latestDeal: "d", pictures: true });
  assert.deepEqual(a, b);
});

test("the month in plain words: analyses used, pictures left, when the count starts again", () => {
  const at = new Date("2026-11-30T10:00:00Z");
  const pictures = allowanceOf(DEFAULT_PICTURE_LIMITS, { picture: 0, stage: 0 }, at);
  const m = monthWords({ used: 3, limit: 5, resetsOn: "2026-12-01" }, pictures);
  assert.equal(m.sentence, "3 of 5 full analyses used · 10 pictures and 5 staged pictures left");
  assert.deepEqual(m.bar, { used: 3, limit: 5 });
  assert.equal(m.detail, "2 left. The count starts again on December 1.");

  // Singulars, and a month that is used up.
  const tight = monthWords({ used: 1, limit: 1, resetsOn: "2027-01-01" }, allowanceOf(DEFAULT_PICTURE_LIMITS, { picture: 9, stage: 4 }, at));
  assert.equal(tight.sentence, "1 of 1 full analysis used · 1 picture and 1 staged picture left");
  assert.equal(tight.detail, "None left. The count starts again on January 1.");

  // No pictures on this site: nothing is said about them.
  assert.equal(monthWords({ used: 0, limit: 5, resetsOn: "2026-12-01" }, null).sentence, "0 of 5 full analyses used");
});

test("the month says nothing it could not read, and never a made-up zero", () => {
  const at = new Date("2026-11-30T10:00:00Z");
  const unreadMonth = monthWords(null, allowanceOf(DEFAULT_PICTURE_LIMITS, { picture: 2, stage: 0 }, at));
  assert.equal(unreadMonth.sentence, "Your full analyses could not be read just now · 8 pictures and 5 staged pictures left");
  assert.equal(unreadMonth.bar, null);
  assert.equal(unreadMonth.detail, null);
  // Pictures that could not be read: what the month allows, not what is left.
  const unreadPictures = monthWords({ used: 2, limit: 5, resetsOn: "2026-12-01" }, unreadAllowance(DEFAULT_PICTURE_LIMITS, at));
  assert.equal(unreadPictures.sentence, "2 of 5 full analyses used · up to 10 pictures and 5 staged pictures a month");
  // A period of 0 with no free analysis of its own (an odd state the limits can be in): switched off.
  const off = monthWords({ used: 0, limit: 0, resetsOn: "2026-12-01" }, null);
  assert.equal(off.sentence, "Full analyses are switched off just now");
  assert.equal(off.bar, null);
});

test("the numbers are the ones the limits enforce: the free first analysis without a plan (2026-12-01), an admin's own month", async () => {
  const store = new MemoryUsageStore();
  const at = new Date("2026-11-20T10:00:00Z");
  for (const who of ["ann", "boss"]) {
    for (let i = 0; i < 3; i++) {
      const id = await store.start({ userId: who, kind: "analyze", at: new Date(`2026-11-0${i + 1}T10:00:00Z`) });
      await store.finish(id, { status: "ok" });
    }
  }
  const free = limitsFromEnv({});
  assert.equal(DEFAULT_LIMITS.monthlyAnalyses, 0);
  // Ann has no plan, and has not had her free analysis yet (these runs took none): it is waiting.
  const ann = monthWords(await usageSummary(store, limitsFor(free, false, {}), "ann", at), null);
  assert.equal(ann.sentence, "Your free analysis: available");
  assert.equal(ann.bar, null);
  assert.equal(ann.detail, "Once per account. It counts only when a run gives a result.");
  // Used, nothing bought, and how to continue said with the prices, buying not open yet.
  const offers = { href: "/app/billing", report: { price: "$12", analyses: 1 }, plan: { price: "$79", analyses: 20 }, open: false, test: false };
  const spent = monthWords({ used: 0, limit: 0, resetsOn: "2026-12-01", first: { allowance: 1, used: 1 }, offers }, null);
  assert.equal(spent.sentence, "Your free analysis: used");
  assert.match(spent.detail ?? "", /^Your report stays in your workspace\. Choose how to continue: a single listing analysis for \$12, or the monthly plan, \$79 for 20 analyses each billing cycle\. Buying is not open yet/);
  // A plan: its cycle, and when it renews.
  const plan = monthWords({ used: 7, limit: 20, resetsOn: "2026-12-30", plan: "plan" }, null);
  assert.equal(plan.sentence, "7 of 20 full analyses used");
  assert.equal(plan.detail, "13 left. Your plan renews on December 30; unused ones do not roll over.");
  const boss = monthWords(await usageSummary(store, limitsFor(free, true, {}), "boss", at), null);
  assert.equal(boss.sentence, `3 of ${DEFAULT_ADMIN_MONTHLY_ANALYSES} full analyses used`);
  assert.deepEqual(boss.bar, { used: 3, limit: DEFAULT_ADMIN_MONTHLY_ANALYSES });
  assert.equal(boss.detail, `${DEFAULT_ADMIN_MONTHLY_ANALYSES - 3} left. The count starts again on December 1.`);
});

const deal = (id: string, over: Partial<DealFigures> = {}): DealFigures & { id: string } => ({ id, askingPrice: 400_000, maxOffer: 420_000, profit: 80_000, verdict: "GO", provider: "rentcast", ...over });

test("a saved deal stands where its card and its own page say (the one colour rule)", () => {
  // The target is made where the asking price is at or under the most to offer; TIGHT with it made is the downside.
  assert.equal(savedStanding(deal("a")), "makes");
  // A verdict that says to check is never beside green (2026-11-30): CHECK THE COMPS is "comps", CHECK FIRST "check".
  assert.equal(savedStanding(deal("a", { verdict: "CHECK FIRST" })), "check");
  assert.equal(savedStanding(deal("a", { verdict: "CHECK THE COMPS" })), "comps");
  assert.equal(savedStanding(deal("a", { verdict: "WORKS", provider: "none" })), "makes");
  assert.equal(savedStanding(deal("a", { verdict: "TIGHT" })), "downside");
  assert.equal(savedStanding(deal("a", { askingPrice: 430_000, profit: 20_000, verdict: "TIGHT" })), "short");
  assert.equal(savedStanding(deal("a", { profit: -5_000, verdict: "PASS" })), "loss");
  assert.equal(savedStanding(deal("a", { profit: 0, verdict: "PASS" })), "none");
  // It is dealStanding itself, on the columns a list keeps.
  const d = deal("a", { verdict: "TIGHT" });
  assert.equal(savedStanding(d), dealStanding({ profit: d.profit, purchasePrice: d.askingPrice, maxAllowableOffer: d.maxOffer, holdsOnDownside: false }));
});

test("the deals shown first: real sold prices before demo, on target before thin before a loss, then by profit", () => {
  const list = [
    deal("demo-rich", { provider: "synthetic", profit: 900_000 }),
    deal("loss", { profit: -10_000, verdict: "PASS" }),
    deal("thin", { askingPrice: 430_000, profit: 30_000, verdict: "TIGHT" }),
    deal("good-small", { profit: 61_000 }),
    deal("good-big", { profit: 120_000 }),
    deal("downside", { profit: 200_000, verdict: "TIGHT" }),
  ];
  assert.deepEqual(bestDeals(list, 3).map((d) => d.id), ["good-big", "good-small", "downside"]);
  // A demo's made-up profit never outranks a deal on real sold prices, however large it is.
  assert.deepEqual(bestDeals(list, 6).map((d) => d.id), ["good-big", "good-small", "downside", "thin", "loss", "demo-rich"]);
  assert.deepEqual(bestDeals([], 3), []);
  assert.deepEqual(bestDeals(list, 0), []);
  // A result that does not say where its numbers came from is a demo (lib/data/demo.ts).
  assert.deepEqual(bestDeals([deal("old", { provider: null, profit: 500_000 }), deal("real", { profit: 1 })], 1).map((d) => d.id), ["real"]);
  // On target first, then the ones to check (weak comps, or check first), then the rest; a deal still waiting for the
  // person's resale value has no profit (its row keeps 0) and comes after every deal that has one.
  const checks = [
    deal("waiting", { provider: "none", verdict: "NEEDS RESALE", profit: 0, maxOffer: 0 }),
    deal("loss", { profit: -10_000, verdict: "PASS" }),
    deal("comps", { profit: 150_000, verdict: "CHECK THE COMPS" }),
    deal("go", { profit: 90_000 }),
    deal("own", { provider: "none", verdict: "WORKS", profit: 70_000 }),
  ];
  assert.deepEqual(bestDeals(checks, 5).map((d) => d.id), ["go", "own", "comps", "loss", "waiting"]);
});

test("to check: a CHECK FIRST verdict, a scenario that comes to CHECK FIRST, or a scenario whose resale is not confirmed; nothing else", () => {
  const list = [deal("go"), deal("check", { verdict: "CHECK FIRST" }), deal("tight", { verdict: "TIGHT" }), deal("review"), deal("both", { verdict: "CHECK FIRST" }), deal("scenario")];
  const marks = new Map([
    ["review", { reviewOpen: true, verdict: "GO" }],
    ["both", { reviewOpen: true, verdict: "CHECK FIRST" }],
    // The analysis says GO (a demo's), and the person's own scenario comes to CHECK FIRST.
    ["scenario", { reviewOpen: false, verdict: "CHECK FIRST" }],
    ["go", { reviewOpen: false, verdict: "GO" }],
  ]);
  const look = needsALook(list, marks, 9);
  assert.deepEqual(look.map((l) => [l.deal.id, l.why]), [
    ["check", ["check-first"]],
    ["review", ["review-resale"]],
    // Said once: the deal's own CHECK FIRST, not the scenario's as well.
    ["both", ["check-first", "review-resale"]],
    ["scenario", ["scenario-check-first"]],
  ]);
  // Never more than asked for; nothing when nothing is open.
  assert.equal(needsALook(list, marks, 2).length, 2);
  assert.deepEqual(needsALook([deal("go"), deal("pass", { verdict: "PASS" })], new Map()), []);
  assert.match(LOOK_WORDS["check-first"], /^Check first/);
  assert.match(LOOK_WORDS["scenario-check-first"], /^Your scenario says check first/);
  assert.match(LOOK_WORDS["review-resale"], /confirm the resale/);
  // Confidence per house (2026-11-30): weak comps, a deal waiting for the person's resale value, a scenario on weak comps.
  const now = needsALook([deal("weak", { verdict: "CHECK THE COMPS" }), deal("waiting", { provider: "none", verdict: "NEEDS RESALE", profit: 0 }), deal("go"), deal("scenario")], new Map([["scenario", { reviewOpen: false, verdict: "CHECK THE COMPS" }]]), 9);
  assert.deepEqual(now.map((l) => [l.deal.id, l.why]), [["weak", ["check-the-comps"]], ["waiting", ["needs-resale"]], ["scenario", ["scenario-check-the-comps"]]]);
  // Nothing in what it says names a box under the verdict (there is none since 2026-11-30), or an accuracy test.
  for (const words of Object.values(LOOK_WORDS)) assert.doesNotMatch(words, /listed under its verdict|what would clear|accuracy/i, words);
});

test("the link box says what its press uses before it starts (2026-12-01); when it would be turned away it says how to continue, and 'switched off' is not 'used up'", () => {
  assert.equal(linkBoxNote(1, false, "first"), "The button starts your free analysis. It counts only when it gives a result.");
  assert.equal(linkBoxNote(2, false, "single"), "The button starts a full analysis: it uses one of the single analyses you bought.");
  assert.equal(linkBoxNote(13, false, "plan"), "The button starts a full analysis: one of your plan's this cycle.");
  // An admin's month is not a plan (2026-12-01).
  assert.equal(linkBoxNote(193, false, "month"), "The button starts a full analysis: one of this month's.");
  // Nothing could be read: nothing is claimed about what is left.
  assert.equal(linkBoxNote(null, false), "The button starts a full analysis.");
  assert.match(linkBoxNote(0, false, "none"), /^You have no full analyses left, so this one will be turned away: choose how to continue under Plan & billing\./);
  assert.match(linkBoxNote(0, true), /^Full analyses are switched off just now, so this one will be turned away\./);
  assert.doesNotMatch(linkBoxNote(0, true), /no full analyses left/);
});

test("a scenario that says check first is said with its reason where it is known, and neutrally where it is not", () => {
  const list = [deal("typed"), deal("unknown"), deal("old", { verdict: "CHECK FIRST" }), deal("unread", { verdict: "CHECK FIRST" })];
  const marks = new Map([
    ["typed", { reviewOpen: false, verdict: "CHECK FIRST", why: "resale-above-full" as const }],
    ["unknown", { reviewOpen: false, verdict: "CHECK FIRST", why: null }],
  ]);
  // "old" was read again today (it stays CHECK FIRST: saved before 28 November); "unread" could not be read.
  const look = needsALook(list, marks, 9, new Set(["old"]));
  assert.deepEqual(look.map((l) => [l.deal.id, l.why]), [
    ["typed", ["scenario-resale-above-full"]],
    ["unknown", ["scenario-check-first"]],
    ["old", ["check-first"]],
    ["unread", ["check-first-open"]],
  ]);
  assert.equal(LOOK_WORDS["scenario-check-first"], "Your scenario says check first: open it to see why.");
  assert.equal(LOOK_WORDS["check-first-open"], "Check first: open it to see why.");
  assert.match(LOOK_WORDS["scenario-resale-above-full"], /its resale is above the house's fully renovated value/);
});
