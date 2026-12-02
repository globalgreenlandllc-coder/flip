import { test } from "node:test";
import assert from "node:assert/strict";
import { BOUNDS, DEFAULT_PLAN, DEFAULT_REPORT, SETTING_KEYS, checkChanges, effectWords, getSetting, money, pictureLimitsOf, pricingWords, resolveSettings, settingsFromEnv, settingsWarnings, usageLimitsOf, validValue } from "./settings.ts";

test("the defaults are the owner's pricing of 2026-12-01 at his prices of 2026-12-02: the first analysis free once, $129 for 20 analyses a cycle and 40 pictures, $10 for a single analysis, $15 a ZIP-code search (planned), selling off", () => {
  const s = settingsFromEnv({});
  assert.deepEqual(s, { free: { first: 1, pictures: 10, staging: 5 }, plan: { priceCents: 12900, analyses: 20, pictures: 40, staging: 5, zips: 5, lookups: 300 }, report: { priceCents: 1000, analyses: 1 }, zip: { priceCents: 1500, checks: 5 }, daily: { analyses: 60, pictures: 200 }, selling: false });
  assert.deepEqual(DEFAULT_PLAN, s.plan);
  assert.deepEqual(DEFAULT_REPORT, s.report);
});

test("where a number comes from: what an admin saved, else the project's setting, else the default", () => {
  const env = { FLIP_FREE_ANALYSES: "2", FLIP_MONTHLY_PICTURES: "12", FLIP_DAILY_ANALYSES_ALL: "90", FLIP_MONTHLY_ANALYSES: "8" };
  // Nothing saved: the project's settings where there is one, the defaults elsewhere. The free month's old setting is not read.
  const fromEnv = resolveSettings({}, env);
  assert.deepEqual([fromEnv.free.first, fromEnv.free.pictures, fromEnv.free.staging, fromEnv.daily.analyses, fromEnv.daily.pictures], [2, 12, 5, 90, 200]);
  // A saved value wins over the project's setting, key by key; the free month's old key is passed over.
  const saved = resolveSettings({ "free.first": 3, "plan.priceCents": 4900, selling: true, ...({ "free.analyses": 9 } as object) }, env);
  assert.deepEqual([saved.free.first, saved.free.pictures, saved.plan.priceCents, saved.selling], [3, 12, 4900, true]);
  // A saved value the key may not hold is passed over: nothing out of bounds is ever enforced or shown.
  const wild = resolveSettings({ "free.first": 5000, "plan.priceCents": 0, "report.analyses": 1.5, selling: "yes" as unknown as boolean }, {});
  assert.deepEqual(wild, settingsFromEnv({}));
  // The limits the server enforces are these same numbers: no free month, the free first analyses for life.
  assert.equal(usageLimitsOf(saved, env).monthlyAnalyses, 0);
  assert.equal(usageLimitsOf(saved, env).first, 3);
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
  assert.equal(validValue("free.first", 500), false);
  assert.equal(validValue("selling", true), true);
  assert.equal(validValue("selling", 1), false);
});

test("an admin's changes: each checked, the whole checked, and only what really changes is a change", () => {
  const now = settingsFromEnv({});
  const ok = checkChanges(now, { "plan.analyses": 25, "plan.priceCents": 12900, "free.first": 1, "free.analyses": 5, nonsense: 1 });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.changed, [{ key: "plan.analyses", from: 20, to: 25 }]);
    assert.equal(ok.next.plan.analyses, 25);
    assert.equal(getSetting(ok.next, "plan.priceCents"), 12900);
  }
  const bad = checkChanges(now, { "plan.analyses": 5000, "report.priceCents": 0 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(bad.problems.map((p) => p.key).sort(), ["plan.analyses", "report.priceCents"]);
  // The paid plan never gives fewer pictures than a person has without a plan, whichever of the two numbers was moved.
  assert.equal(checkChanges(now, { "plan.pictures": 5 }).ok, false);
  assert.equal(checkChanges(now, { "free.pictures": 50 }).ok, false);
  assert.equal(checkChanges(now, { "free.pictures": 50, "plan.pictures": 60 }).ok, true);
  // The free first analyses are for life, not a month: any number in bounds, whatever the plan gives.
  assert.equal(checkChanges(now, { "free.first": 10 }).ok, true);
  assert.equal(checkChanges(now, { "free.first": 0 }).ok, true);
});

test("the words: prices as written, and what a change does", () => {
  assert.deepEqual([money(12900), money(1000), money(950), money(100_000), money(905)], ["$129", "$10", "$9.50", "$1,000", "$9.05"]);
  const words = pricingWords(settingsFromEnv({}), true);
  assert.equal(words.free, "Your first full analysis free, once per account. No card needed.");
  assert.equal(pricingWords(resolveSettings({ "free.first": 3 }, {}), true).free, "Your first 3 full analyses free, once per account. No card needed.");
  assert.match(pricingWords(resolveSettings({ "free.first": 0 }, {}), true).free, /^Full analyses are paid/);
  assert.equal(words.plan.price, "$129");
  assert.equal(words.report.price, "$10");
  assert.match(words.plan.gives, /^20 full analyses, 5 ZIP codes in Find deals, 40 renovation pictures and 5 staged pictures in each billing cycle, no rollover\. Cancel any time/);
  assert.match(pricingWords(resolveSettings({ "plan.zips": 1 }, {}), true).plan.gives, /^20 full analyses, 1 ZIP code in Find deals, /);
  assert.doesNotMatch(pricingWords(resolveSettings({ "plan.zips": 0 }, {}), true).plan.gives, /ZIP/);
  // Where Find deals does not run (no sold prices connected), the plan names no ZIP codes.
  assert.doesNotMatch(pricingWords(settingsFromEnv({}), true, false).plan.gives, /ZIP|Find deals/);
  assert.match(words.report.gives, /^One full analysis, bought once, when you need one more\. Used only after a plan's own analyses are spent, and good for 12 months\./);
  // No free month is promised anywhere.
  for (const w of [words.free, words.plan.gives, words.report.gives]) assert.doesNotMatch(w, /a month for each|free plan/i);
  // Where AI pictures are not set up, no plan promises any.
  assert.equal(pricingWords(settingsFromEnv({}), false).freePictures, null);
  assert.doesNotMatch(pricingWords(settingsFromEnv({}), false).plan.gives, /picture/);
  // A price reaches new purchases only; a quota reaches everyone on the plan at once.
  assert.match(effectWords("plan.priceCents", 12900, 8900), /from \$129 to \$89 for NEW subscribers only\. Everyone already subscribed keeps paying the price they signed up at\./);
  assert.match(effectWords("plan.analyses", 20, 25), /20 becomes 25\. Every subscriber of the monthly plan has the new number from now on, in the billing cycle they are already in too/);
  assert.match(effectWords("free.pictures", 10, 5), /Everyone without a plan has the new number from now on/);
  assert.match(effectWords("free.first", 1, 2), /2 full analyses free for life, once per account \(it was 1\)/);
  assert.match(effectWords("report.priceCents", 1000, 1500), /A single listing analysis's price goes from \$10 to \$15/);
  // The package of 2026-12-02: what the plan includes of ZIP codes, checked homes and lookups, each said as what it changes.
  assert.match(effectWords("plan.zips", 5, 3), /3/);
  assert.equal(effectWords("zip.checks", 5, 3), "Each open ZIP code lets 3 of its homes be checked closer (it was 5), for everyone, in the ZIP codes they have open now too.");
  assert.equal(effectWords("plan.lookups", 300, 400), "One subscriber may use 400 sold-price lookups in any 31 days (it was 300). Everyone together is still held to the project's own number (FLIP_RENTCAST_REQUESTS).");
  // An admin's numbers are held to their bounds: a ZIP code always lets at least one home be checked.
  assert.deepEqual([resolveSettings({ "zip.checks": 0 }, {}).zip.checks, resolveSettings({ "zip.checks": 3 }, {}).zip.checks, resolveSettings({ "plan.zips": 0 }, {}).plan.zips, resolveSettings({ "plan.lookups": 9_999_999 }, {}).plan.lookups], [5, 3, 0, 300]);
  assert.match(effectWords("selling", false, true), /Selling is switched ON\. With a live Stripe key connected, everyone sees the buy buttons and can pay; with a test key, still only admins\./);
});

test("the paid plan never gives fewer pictures than a person has without one, however the numbers came to be: enforced when read, and said on the admin page", () => {
  // A project setting raises the pictures without a plan above what the paid one gives; the old free month's setting is not read.
  const env = { FLIP_MONTHLY_ANALYSES: "40", FLIP_MONTHLY_PICTURES: "50" };
  const s = resolveSettings({}, env);
  assert.deepEqual([s.free.first, s.plan.analyses, s.free.pictures, s.plan.pictures, s.plan.staging], [1, 20, 50, 50, 5]);
  const warnings = settingsWarnings({}, env);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^Without a plan a person has 50 renovation pictures a month and the monthly plan gives 40: a paid plan never gives less, so the monthly plan gives 50 until one of the two numbers is changed/);
  // Saved numbers that keep the rule: nothing to say.
  assert.deepEqual(settingsWarnings({ "plan.analyses": 60, "plan.pictures": 60 }, env), []);
  assert.deepEqual(settingsWarnings({}, {}), []);
});

test("the ZIP-code search's price is a setting: $15 a ZIP code by default, bounded like a price, and its change said in words", () => {
  assert.equal(getSetting(settingsFromEnv({}), "zip.priceCents"), 1500);
  assert.equal(resolveSettings({ "zip.priceCents": 1900 }, {}).zip.priceCents, 1900);
  assert.equal(validValue("zip.priceCents", 50), false);
  assert.equal(validValue("zip.priceCents", 2000), true);
  assert.equal(effectWords("zip.priceCents", 1500, 1900), "A ZIP code in Find deals goes from $15 to $19 for the next one bought. ZIP codes already open stay open until their day.");
});
