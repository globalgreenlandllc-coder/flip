import { test } from "node:test";
import assert from "node:assert/strict";
import { freeListingWords, planOffer } from "./offer.ts";
import { resolveSettings, settingsFromEnv } from "./settings.ts";

const base = { signedIn: false, onSale: false, realSales: false, pictures: null, lookups: null };

test("the pricing's words are the settings in force: the defaults give $10, $15 a ZIP code and $129 for 20, the first analysis free once", () => {
  const o = planOffer(settingsFromEnv({}), { ...base, realSales: true });
  assert.deepEqual(
    o.cards.map((c) => [c.key, c.price, c.per, Boolean(c.planned)]),
    [
      ["report", "$10", "/ listing analysis", false],
      ["zip", "$15", "/ ZIP code", false],
      ["plan", "$129", "/month", false],
    ],
  );
  assert.deepEqual(o.cards[1].ticks, ["One ZIP code open for 7 days: search it as often as you like", "Three setups of your own: compare three budgets side by side", "Check homes: a closer look at up to 5 of its homes", "Your first ZIP code is free, once per account", "Individual listing analyses are separate", "The monthly plan includes 5 each billing month"]);
  assert.equal(o.free?.allowance, "Your first full analysis free, once per account");
  assert.equal(o.free?.line, "1 free listing analysis per new account. No credit card required. This is a one-time allowance, not a monthly free plan.");
  // The monthly card as the owner worded it (2026-12-02): four allowances, and what full use of two of them saves.
  assert.deepEqual(planOffer(settingsFromEnv({}), { ...base, realSales: true, pictures: { free: 10, plan: 40 } as never }).cards[2].ticks, [
    "20 complete property analyses",
    "5 ZIP-code searches",
    "One Check homes batch per included ZIP search, up to 5 homes each",
    "Up to 40 renovation images",
    "Unused subscription allowances do not roll over",
  ]);
  assert.equal(o.cards[2].note, "5 ZIP searches included per billing month. Additional searches are $15 each. After 20 analyses: a $10 analysis, or wait for renewal.");
  assert.equal(o.cards[2].saving, "Save $146 compared with buying 20 analyses and 5 ZIP searches separately, when you use the full monthly allowance.");
  // Nowhere is the sum of the two a former price, and no saving is promised without its condition.
  assert.doesNotMatch(JSON.stringify(o), /\$275|was \$|53%/);
  assert.ok([o.cards[0], o.cards[1]].every((c) => c.saving === undefined));
  assert.equal(o.line, "Buying opens soon. Today your first listing analysis is free.");
  assert.deepEqual(o.start, { href: "/sign-up?redirect_url=%2Fapp%2Fanalyze", label: "Analyze one listing free" });
});

test("…and follow what an admin saved: another price for each, another allowance, another number free", () => {
  const s = resolveSettings({ "report.priceCents": 1400, "zip.priceCents": 1900, "plan.priceCents": 8900, "plan.analyses": 25, "free.first": 3 }, {});
  const o = planOffer(s, { ...base, realSales: true });
  assert.deepEqual(o.cards.map((c) => c.price), ["$14", "$19", "$89"]);
  assert.ok(o.cards[2].ticks.includes("25 complete property analyses") && o.cards[2].ticks.includes("5 ZIP-code searches"));
  assert.equal(o.cards[2].note, "5 ZIP searches included per billing month. Additional searches are $19 each. After 25 analyses: a $14 analysis, or wait for renewal.");
  // The saving is worked out from the prices in force: 25 x $14 + 5 x $19 = $445, less $89.
  assert.equal(o.cards[2].saving, "Save $356 compared with buying 25 analyses and 5 ZIP searches separately, when you use the full monthly allowance.");
  assert.ok(planOffer(resolveSettings({ "zip.checks": 1 }, {}), { ...base, realSales: true }).cards[2].ticks.includes("One Check homes batch per included ZIP search, up to 1 home each"));
  // A plan that saves nothing at full use says no saving; one that includes no ZIP codes says they are separate, as before.
  assert.equal(planOffer(resolveSettings({ "plan.priceCents": 27500 }, {}), { ...base, realSales: true }).cards[2].saving, undefined);
  const none = planOffer(resolveSettings({ "plan.zips": 0 }, {}), { ...base, realSales: true });
  assert.deepEqual([none.cards[2].ticks.includes("ZIP codes are separate at $15 each"), none.cards[2].saving, none.cards[2].note, none.cards[1].ticks.at(-1)], [true, undefined, "After 20: choose a $10 analysis or wait for renewal.", "Not included in the monthly plan"]);
  assert.equal(o.free?.heading, "Your first 3 listing analyses are free.");
  assert.equal(o.line, "Buying opens soon. Today your first 3 listing analyses are free.");
  assert.match(o.fold.find((p) => p.id === "zip")!.lines[0], /^\$19 opens one ZIP code in Find deals for 7 days: /);
});

test("the ZIP-code search is bought in Find deals, where the ZIP code is named; with no sold prices connected there is none to buy; on sale the line says what is bought, honestly", () => {
  const o = planOffer(settingsFromEnv({}), { ...base, onSale: true, signedIn: true, realSales: true });
  const zip = o.cards.find((c) => c.key === "zip")!;
  assert.deepEqual([zip.planned, zip.buyHref, zip.buyLabel], [undefined, "/app/find", "Search a ZIP code"]);
  assert.deepEqual(o.cards.filter((c) => c.buyHref).map((c) => c.buyHref), ["/app/billing", "/app/find", "/app/billing"]);
  // Signed out: through sign-up, and back to Find deals.
  assert.equal(planOffer(settingsFromEnv({}), { ...base, onSale: true, realSales: true }).cards[1].buyHref, "/sign-up?redirect_url=%2Fapp%2Ffind");
  // No sold prices connected: no search to sell.
  const demo = planOffer(settingsFromEnv({}), { ...base, onSale: true, signedIn: true }).cards[1];
  assert.deepEqual([demo.planned, demo.buyHref, demo.note], [true, undefined, "Opens once real sold prices are connected here."]);
  assert.match(o.line, /Its resale estimate has not been measured against completed flips yet/);
  assert.deepEqual(o.start, { href: "/app/analyze", label: "Analyze a listing" });
});

test("with nothing free, the free card's words are gone and nothing says free", () => {
  const o = planOffer(resolveSettings({ "free.first": 0 }, {}), base);
  assert.equal(o.free, null);
  assert.equal(o.line, "Buying opens soon.");
  assert.equal(o.start.label, "Create an account");
  assert.equal(freeListingWords(1), "1 free listing analysis");
  assert.equal(freeListingWords(4), "4 free listing analyses");
});

test("the fold promises the deal finder and real sold prices only where they are connected", () => {
  const demo = planOffer(settingsFromEnv({}), base).fold.flatMap((p) => p.lines).join(" ");
  assert.match(demo, /on demo sales data for now/);
  assert.doesNotMatch(demo, /Find deals|real sold prices/);
  const real = planOffer(settingsFromEnv({}), { ...base, realSales: true }).fold.flatMap((p) => p.lines).join(" ");
  assert.match(real, /on real sold prices wherever a house can be looked up \(an estimate, marked est\.\)/);
  assert.match(real, /Find deals by ZIP code \(your first ZIP code free\) and Quick numbers, which use up no analysis/);
  assert.match(real, /\$15 opens one ZIP code in Find deals for 7 days/);
  assert.match(real, /Check homes: each open ZIP code lets you look closer at up to 5 of its homes/);
  assert.match(real, /The monthly plan includes 5 ZIP codes in each billing month; more are \$15 each\./);
  // With no sold prices connected nothing included is said to be there already: no batch of checked homes, no saving.
  const planned = planOffer(settingsFromEnv({}), base).cards[2];
  assert.deepEqual([planned.ticks.includes("5 ZIP-code searches, once real sold prices are connected here"), planned.ticks.some((t) => /Check homes/.test(t)), planned.saving], [true, false, undefined]);
});
