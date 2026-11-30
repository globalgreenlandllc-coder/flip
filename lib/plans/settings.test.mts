import { test } from "node:test";
import assert from "node:assert/strict";
import { BOUNDS, DEFAULT_PLAN, DEFAULT_REPORT, SETTING_KEYS, checkChanges, effectWords, getSetting, money, pictureLimitsOf, pricingWords, resolveSettings, settingsFromEnv, settingsWarnings, usageLimitsOf, validValue } from "./settings.ts";

test("the defaults are the owner's choices of 2026-11-30: 5 free, $39 for 20 analyses and 40 pictures, $9 for one report, selling off", () => {
  const s = settingsFromEnv({});
  assert.deepEqual(s, { free: { analyses: 5, pictures: 10, staging: 5 }, plan: { priceCents: 3900, analyses: 20, pictures: 40, staging: 5 }, report: { priceCents: 900, analyses: 1 }, daily: { analyses: 60, pictures: 200 }, selling: false });
  assert.deepEqual(DEFAULT_PLAN, s.plan);
  assert.deepEqual(DEFAULT_REPORT, s.report);
});

test("where a number comes from: what an admin saved, else the project's setting, else the default", () => {
  const env = { FLIP_MONTHLY_ANALYSES: "8", FLIP_MONTHLY_PICTURES: "12", FLIP_DAILY_ANALYSES_ALL: "90" };
  // Nothing saved: the project's settings where there is one, the defaults elsewhere.
  const fromEnv = resolveSettings({}, env);
  assert.deepEqual([fromEnv.free.analyses, fromEnv.free.pictures, fromEnv.free.staging, fromEnv.daily.analyses, fromEnv.daily.pictures], [8, 12, 5, 90, 200]);
  // A saved value wins over the project's setting, key by key.
  const saved = resolveSettings({ "free.analyses": 3, "plan.priceCents": 4900, selling: true }, env);
  assert.deepEqual([saved.free.analyses, saved.free.pictures, saved.plan.priceCents, saved.selling], [3, 12, 4900, true]);
  // A saved value the key may not hold is passed over: nothing out of bounds is ever enforced or shown.
  const wild = resolveSettings({ "free.analyses": 5000, "plan.priceCents": 0, "report.analyses": 1.5, selling: "yes" as unknown as boolean }, {});
  assert.deepEqual(wild, settingsFromEnv({}));
  // The limits the server enforces are these same numbers.
  assert.equal(usageLimitsOf(saved, env).monthlyAnalyses, 3);
  assert.equal(usageLimitsOf(saved, env).dailyAnalysesAll, 90);
  assert.deepEqual([pictureLimitsOf(saved, env).monthlyPictures, pictureLimitsOf(saved, env).monthlyStaging, pictureLimitsOf(saved, env).dailyAll], [12, 5, 200]);
});

test("bounds: no negative number, no free paid item, no slip of the keyboard that gives the site away", () => {
  for (const key of SETTING_KEYS) {
    if (key === "selling") continue;
    const b = BOUNDS[key];
    assert.equal(validValue(key, b.min), true, key);
    assert.equal(validValue(key, b.max), true, key);
    for (const bad of [b.min - 1, b.max + 1, -1, 1.5, Number.NaN, "5", null, true]) assert.equal(validValue(key, bad), false, `${key} ${String(bad)}`);
  }
  // A price is never zero; a paid item gives at least one analysis.
  assert.equal(validValue("plan.priceCents", 0), false);
  assert.equal(validValue("report.priceCents", 0), false);
  assert.equal(validValue("plan.analyses", 0), false);
  assert.equal(validValue("report.analyses", 0), false);
  // 5,000 analyses for the price of 50 is refused.
  assert.equal(validValue("plan.analyses", 5000), false);
  assert.equal(validValue("free.analyses", 500), false);
  assert.equal(validValue("selling", true), true);
  assert.equal(validValue("selling", 1), false);
});

test("an admin's changes: each checked, the whole checked, and only what really changes is a change", () => {
  const now = settingsFromEnv({});
  const ok = checkChanges(now, { "plan.analyses": 25, "plan.priceCents": 3900, "free.analyses": 5, nonsense: 1 });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.changed, [{ key: "plan.analyses", from: 20, to: 25 }]);
    assert.equal(ok.next.plan.analyses, 25);
    assert.equal(getSetting(ok.next, "plan.priceCents"), 3900);
  }
  const bad = checkChanges(now, { "plan.analyses": 5000, "report.priceCents": 0 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(bad.problems.map((p) => p.key).sort(), ["plan.analyses", "report.priceCents"]);
  // A paid plan never gives less than the free one, whichever of the two numbers was moved.
  const under = checkChanges(now, { "free.analyses": 30 });
  assert.equal(under.ok, false);
  if (!under.ok) assert.match(under.problems[0].message, /cannot give fewer analyses \(20\) than the free plan \(30\)/);
  assert.equal(checkChanges(now, { "plan.pictures": 5 }).ok, false);
  assert.equal(checkChanges(now, { "free.analyses": 30, "plan.analyses": 40 }).ok, true);
});

test("the words: prices as written, and what a change does", () => {
  assert.deepEqual([money(3900), money(950), money(100_000), money(905)], ["$39", "$9.50", "$1,000", "$9.05"]);
  const words = pricingWords(settingsFromEnv({}), true);
  assert.equal(words.free, "5 full analyses a month");
  assert.equal(words.plan.price, "$39");
  assert.match(words.plan.gives, /^20 full analyses, 40 renovation pictures and 5 staged pictures in each billing month\. Cancel any time/);
  assert.match(words.report.gives, /^1 full analysis more, bought once\. It is used only after your month's own analyses are spent, and is good for 12 months\./);
  // Where AI pictures are not set up, no plan promises any.
  assert.equal(pricingWords(settingsFromEnv({}), false).freePictures, null);
  assert.doesNotMatch(pricingWords(settingsFromEnv({}), false).plan.gives, /picture/);
  // A price reaches new purchases only; a quota reaches everyone on the plan at once.
  assert.match(effectWords("plan.priceCents", 3900, 4900), /from \$39 to \$49 for NEW subscribers only\. Everyone already subscribed keeps paying the price they signed up at\./);
  assert.match(effectWords("plan.analyses", 20, 25), /20 becomes 25\. Every subscriber of the monthly plan has the new number from now on/);
  assert.match(effectWords("free.analyses", 5, 3), /Everyone on the free plan has the new number from now on/);
  assert.match(effectWords("selling", false, true), /Selling is switched ON\. With a live Stripe key connected, everyone sees the buy buttons and can pay; with a test key, still only admins\./);
});

test("a paid plan never gives less than the free one, however the numbers came to be: enforced when read, and said on the admin page", () => {
  // A project setting raises the free plan above what the paid one gives.
  const env = { FLIP_MONTHLY_ANALYSES: "40", FLIP_MONTHLY_PICTURES: "50" };
  const s = resolveSettings({}, env);
  assert.deepEqual([s.free.analyses, s.plan.analyses, s.free.pictures, s.plan.pictures, s.plan.staging], [40, 40, 50, 50, 5]);
  const warnings = settingsWarnings({}, env);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /^The free plan gives 40 full analyses a month and the monthly plan 20: a paid plan never gives less than the free one, so the monthly plan gives 40 until one of the two numbers is changed/);
  // Saved numbers that keep the rule: nothing to say.
  assert.deepEqual(settingsWarnings({ "plan.analyses": 60, "plan.pictures": 60 }, env), []);
  assert.deepEqual(settingsWarnings({}, {}), []);
});
