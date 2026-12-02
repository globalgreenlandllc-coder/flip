import { test } from "node:test";
import assert from "node:assert/strict";
import { freeListingWords, planOffer } from "./offer.ts";
import { resolveSettings, settingsFromEnv } from "./settings.ts";

const base = { signedIn: false, onSale: false, realSales: false, pictures: null, lookups: null };

test("the pricing's words are the settings in force: the defaults give $10, $15 a ZIP code and $99 for 20, the first analysis free once", () => {
  const o = planOffer(settingsFromEnv({}), { ...base, realSales: true });
  assert.deepEqual(
    o.cards.map((c) => [c.key, c.price, c.per, Boolean(c.planned)]),
    [
      ["report", "$10", "/ listing analysis", false],
      ["zip", "$15", "/ ZIP code", false],
      ["plan", "$99", "/month", false],
    ],
  );
  assert.deepEqual(o.cards[1].ticks, ["One ZIP code open for 7 days: search it as often as you like", "Your first ZIP code is free, once per account", "Individual listing analyses are separate", "Not included in the monthly plan"]);
  assert.equal(o.free?.allowance, "Your first full analysis free, once per account");
  assert.equal(o.free?.line, "1 free listing analysis per new account. No credit card required. This is a one-time allowance, not a monthly free plan.");
  assert.ok(o.cards[2].ticks.includes("20 listing analyses per billing month") && o.cards[2].ticks.includes("ZIP codes are separate at $15 each"));
  assert.equal(o.line, "Buying opens soon. Today your first listing analysis is free.");
  assert.deepEqual(o.start, { href: "/sign-up?redirect_url=%2Fapp%2Fanalyze", label: "Analyze one listing free" });
});

test("…and follow what an admin saved: another price for each, another allowance, another number free", () => {
  const s = resolveSettings({ "report.priceCents": 1400, "zip.priceCents": 1900, "plan.priceCents": 8900, "plan.analyses": 25, "free.first": 3 }, {});
  const o = planOffer(s, { ...base, realSales: true });
  assert.deepEqual(o.cards.map((c) => c.price), ["$14", "$19", "$89"]);
  assert.ok(o.cards[2].ticks.includes("25 listing analyses per billing month") && o.cards[2].ticks.includes("ZIP codes are separate at $19 each"));
  assert.equal(o.cards[2].note, "After 25: choose a $14 analysis or wait for renewal.");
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
});
