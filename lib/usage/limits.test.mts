import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ADMIN_MONTHLY_ANALYSES, DEFAULT_FIRST_ANALYSES, DEFAULT_LIMITS, FIRST_HOLD_MINUTES, MemoryUsageStore, STARTED_COUNTS_FOR_MINUTES, admit, allowanceWords, analysesLeft, dayStart, hoursUntil, limitsFor, limitsFromEnv, monthStart, nextMonthStart, nextRunUses, offerWords, usageSummary, type Offers, type UsageLimits } from "./limits.ts";

const at = (iso: string) => new Date(iso);
/** A person with room in a period (a plan's billing cycle, or an admin's month): what most tests here run on. */
const limits = (over: Partial<UsageLimits> = {}): UsageLimits => ({ ...DEFAULT_LIMITS, monthlyAnalyses: 5, ...over });
/** Someone with no plan (2026-12-01): no period of their own, the free first analysis for life. */
const noPlan = (over: Partial<UsageLimits> = {}): UsageLimits => ({ ...DEFAULT_LIMITS, monthlyAnalyses: 0, first: 1, analysesPerWindow: 99, attemptsPerWindow: 99, ...over });

test("limits come from the project's settings, and a bad setting falls back to the default", () => {
  assert.deepEqual(limitsFromEnv({}), { ...DEFAULT_LIMITS, first: DEFAULT_FIRST_ANALYSES });
  const set = limitsFromEnv({ FLIP_MONTHLY_ANALYSES: "12", FLIP_FREE_ANALYSES: "2", FLIP_ANALYSES_PER_10_MIN: "3", FLIP_ATTEMPTS_PER_10_MIN: "9", FLIP_QUICK_PER_10_MIN: "20", FLIP_DAILY_ANALYSES_ALL: "0" });
  // The free month's old setting is not read any more (2026-12-01): there is no free month.
  assert.equal(set.monthlyAnalyses, 0);
  assert.equal(set.first, 2);
  assert.equal(set.analysesPerWindow, 3);
  assert.equal(set.attemptsPerWindow, 9);
  assert.equal(set.quickPerWindow, 20);
  // 0 is a real setting: it turns the thing off.
  assert.equal(set.dailyAnalysesAll, 0);
  for (const bad of ["", "  ", "abc", "-5", "2.5", "1e400"]) assert.equal(limitsFromEnv({ FLIP_FREE_ANALYSES: bad }).first, DEFAULT_FIRST_ANALYSES, JSON.stringify(bad));
});

test("no free month (2026-12-01): someone with no plan has the free first analysis; an admin's month is their own, and nothing else of theirs is different", async () => {
  assert.equal(DEFAULT_LIMITS.monthlyAnalyses, 0);
  const free = limitsFromEnv({});
  assert.equal(free.first, 1);
  // Anyone else: the limits as they are.
  assert.equal(limitsFor(free, false, {}), free);
  // An admin: a month of their own and no free first analysis. The short-window limits and the day's ceiling stay.
  const admin = limitsFor(free, true, {});
  const expected: UsageLimits = { ...free, monthlyAnalyses: DEFAULT_ADMIN_MONTHLY_ANALYSES };
  delete expected.first;
  assert.deepEqual(admin, expected);
  // The setting, and a setting that is not a number.
  assert.equal(limitsFor(free, true, { FLIP_ADMIN_MONTHLY_ANALYSES: "60" }).monthlyAnalyses, 60);
  assert.equal(limitsFor(free, true, { FLIP_ADMIN_MONTHLY_ANALYSES: "many" }).monthlyAnalyses, DEFAULT_ADMIN_MONTHLY_ANALYSES);
  // Never less than a plan's, whatever the setting says.
  assert.equal(limitsFor(limits({ monthlyAnalyses: 300 }), true, {}).monthlyAnalyses, 300);
  assert.equal(limitsFor(limits({ monthlyAnalyses: 20 }), true, { FLIP_ADMIN_MONTHLY_ANALYSES: "2" }).monthlyAnalyses, 20);

  // In use: the second analysis is refused to someone with no plan, and goes through for an admin.
  const store = new MemoryUsageStore();
  const ann1 = await admit(store, limitsFor(noPlan(), false, {}), { userId: "ann", kind: "analyze", at: at("2026-11-01T10:00:00Z") });
  assert.equal(ann1.ok, true);
  if (ann1.ok) {
    assert.deepEqual(ann1.usage, { used: 0, limit: 0, resetsOn: "2026-12-01", first: { allowance: 1, used: 1 }, usedFirst: true });
    await store.finish(ann1.runId, { status: "ok" });
  }
  const ann2 = await admit(store, limitsFor(noPlan(), false, {}), { userId: "ann", kind: "analyze", at: at("2026-12-10T10:00:00Z") });
  assert.equal(ann2.ok, false);
  if (!ann2.ok) {
    assert.equal(ann2.reason, "monthly");
    assert.match(ann2.message, /^Your free analysis is used\. Your saved reports stay open, and Quick numbers still works\./);
    assert.deepEqual(ann2.usage.first, { allowance: 1, used: 1 });
  }
  for (let i = 0; i < 6; i++) {
    const boss = await admit(store, limitsFor(noPlan(), true, {}), { userId: "boss", kind: "analyze", at: at(`2026-11-0${i + 1}T11:00:00Z`) });
    assert.equal(boss.ok, true);
    if (boss.ok) await store.finish(boss.runId, { status: "ok" });
  }
  assert.deepEqual((await usageSummary(store, limitsFor(noPlan(), true, {}), "boss", at("2026-11-10T10:00:00Z"))), { used: 6, limit: DEFAULT_ADMIN_MONTHLY_ANALYSES, resetsOn: "2026-12-01" });
});

test("the free first analysis: taken when a run starts, kept only with a result, given back on a failure, a refusal or a run that died", async () => {
  const store = new MemoryUsageStore();
  const l = noPlan();
  const t0 = at("2026-12-02T10:00:00Z");
  // A run that fails (the AI answered, then something went wrong on RenoFlip's side): the free analysis comes back.
  const failed = await admit(store, l, { userId: "ann", kind: "analyze", at: t0 });
  assert.equal(failed.ok && failed.usage.usedFirst, true);
  if (failed.ok) await store.finish(failed.runId, { status: "failed" });
  assert.deepEqual((await usageSummary(store, l, "ann", t0)).first, { allowance: 1, used: 0 });
  // One that ends without an answer: the same.
  const blocked = await admit(store, l, { userId: "ann", kind: "analyze", at: t0 });
  if (blocked.ok) await store.finish(blocked.runId, { status: "free" });
  assert.deepEqual((await usageSummary(store, l, "ann", t0)).first, { allowance: 1, used: 0 });
  // One whose function died: held while it could still be going, back after.
  const died = await admit(store, l, { userId: "ann", kind: "analyze", at: t0 });
  assert.equal(died.ok, true);
  assert.deepEqual((await usageSummary(store, l, "ann", new Date(t0.getTime() + 60_000))).first, { allowance: 1, used: 1 });
  const later = new Date(t0.getTime() + (STARTED_COUNTS_FOR_MINUTES + 1) * 60_000);
  assert.deepEqual((await usageSummary(store, l, "ann", later)).first, { allowance: 1, used: 0 });
  // A run with a result keeps it, for life: next month too.
  const ok = await admit(store, l, { userId: "ann", kind: "analyze", at: later });
  assert.equal(ok.ok && ok.usage.usedFirst, true);
  if (ok.ok) await store.finish(ok.runId, { status: "ok" });
  const next = await admit(store, l, { userId: "ann", kind: "analyze", at: at("2027-03-01T10:00:00Z") });
  assert.equal(next.ok, false);
  // Turned away by another limit after taking it: given back with the run.
  const tight = noPlan({ dailyAnalysesAll: 0 });
  const day = await admit(store, tight, { userId: "bob", kind: "analyze", at: t0 });
  assert.equal(!day.ok && day.reason, "daily");
  assert.deepEqual(day.usage.first, { allowance: 1, used: 0 });
  assert.equal(store.firsts.filter((f) => f.userId === "bob").length, 0);
});

test("the free first analysis is taken once however many tabs ask at the same moment", async () => {
  const store = new MemoryUsageStore();
  const when = at("2026-12-02T10:00:00Z");
  const gates = await Promise.all(Array.from({ length: 8 }, () => admit(store, noPlan(), { userId: "ann", kind: "analyze", at: when })));
  assert.equal(gates.filter((g) => g.ok).length, 1);
  assert.equal(store.firsts.length, 1);
  // An admin's raised number reaches them too: three free ones, three runs.
  const three = await Promise.all(Array.from({ length: 5 }, () => admit(store, noPlan({ first: 3 }), { userId: "bob", kind: "analyze", at: when })));
  assert.equal(three.filter((g) => g.ok).length, 3);
  // None free: nothing to take.
  assert.equal((await admit(store, noPlan({ first: 0 }), { userId: "cy", kind: "analyze", at: when })).ok, false);
});

test("while the free analysis is held by a run still going, another tab is told it is running, not used; a hold lasts 3 minutes", async () => {
  const store = new MemoryUsageStore();
  const t0 = at("2026-12-02T10:00:00Z");
  const offers: Offers = { href: "/app/billing", report: { price: "$12", analyses: 1 }, plan: { price: "$79", analyses: 20 }, open: false, test: false };
  const plus = (s: number) => new Date(t0.getTime() + s * 1000);
  const first = await admit(store, noPlan({ offers }), { userId: "ann", kind: "analyze", at: t0 });
  assert.equal(first.ok && first.usage.usedFirst, true);
  const second = await admit(store, noPlan({ offers }), { userId: "ann", kind: "analyze", at: plus(20) });
  assert.equal(!second.ok && second.reason, "running");
  assert.equal(!second.ok && second.message, "Your free analysis is running in another tab or window. Its result shows there, and is saved in My deals. Give it a few minutes and try again.");
  assert.equal(!second.ok && second.retryAfterSeconds, FIRST_HOLD_MINUTES * 60);
  // Not "Choose how to continue": nothing is used up yet.
  assert.equal(second.usage.offers, undefined);
  // The first run gives a result: now it is used, and the next is told so, with how to continue.
  if (first.ok) await store.finish(first.runId, { status: "ok" });
  const third = await admit(store, noPlan({ offers }), { userId: "ann", kind: "analyze", at: plus(90) });
  assert.equal(!third.ok && third.reason, "monthly");
  assert.match(!third.ok ? third.message : "", /^Your free analysis is used\. .*Choose how to continue: a single listing analysis for \$12/);
  // A run that died: its hold stops counting after FIRST_HOLD_MINUTES (a run lasts two minutes at most), and the free
  // analysis is the person's again; the dead hold is cleared.
  assert.equal(FIRST_HOLD_MINUTES, 3);
  const died = await admit(store, noPlan(), { userId: "bob", kind: "analyze", at: t0 });
  assert.equal(died.ok, true);
  assert.equal((await admit(store, noPlan(), { userId: "bob", kind: "analyze", at: plus(170) })).ok, false);
  const after = await admit(store, noPlan(), { userId: "bob", kind: "analyze", at: plus(FIRST_HOLD_MINUTES * 60 + 1) });
  assert.equal(after.ok && after.usage.usedFirst, true);
  assert.deepEqual(store.firsts.filter((f) => f.userId === "bob").map((f) => f.runId), [after.ok ? after.runId : ""]);
});

test("a hold whose run is recorded 'ok' is a used free analysis, never cleared; an account with a result and nothing on record has used its free one", async () => {
  const store = new MemoryUsageStore();
  const t0 = at("2026-12-02T10:00:00Z");
  const later = new Date(t0.getTime() + 10 * 60_000);
  const g = await admit(store, noPlan(), { userId: "ann", kind: "analyze", at: t0 });
  assert.equal(g.ok, true);
  // The run's end is written and its hold's is not (the database store writes both in one transaction; this holds anyway).
  const run = store.runs.find((r) => g.ok && r.id === g.runId)!;
  run.outcome = { status: "ok" };
  assert.deepEqual((await usageSummary(store, noPlan(), "ann", later)).first, { allowance: 1, used: 1 });
  assert.equal((await admit(store, noPlan(), { userId: "ann", kind: "analyze", at: later })).ok, false);
  assert.deepEqual(store.firsts.filter((f) => f.userId === "ann").map((f) => f.runId), [run.id]);
  // A result from before the pricing (or between its migration and its code going live), and no free analysis on
  // record: it was the free one. Written down when the person next asks.
  store.runs.push({ id: "old_ok", userId: "bob", kind: "analyze", source: null, at: at("2026-11-20T10:00:00Z"), outcome: { status: "ok" } });
  const bob = await admit(store, noPlan(), { userId: "bob", kind: "analyze", at: t0 });
  assert.equal(!bob.ok && bob.reason, "monthly");
  assert.match(!bob.ok ? bob.message : "", /^Your free analysis is used\./);
  assert.deepEqual(store.firsts.filter((f) => f.userId === "bob").map((f) => [f.runId, f.status]), [["old_ok", "used"]]);
  // A run that failed gave no result: it used nothing.
  store.runs.push({ id: "old_failed", userId: "cy", kind: "analyze", source: null, at: at("2026-11-20T10:00:00Z"), outcome: { status: "failed" } });
  const cy = await admit(store, noPlan(), { userId: "cy", kind: "analyze", at: t0 });
  assert.equal(cy.ok && cy.usage.usedFirst, true);
});

test("what the next run uses, and the allowance in a few words", () => {
  const first = { used: 0, limit: 0, resetsOn: "2026-12-30", first: { allowance: 1, used: 0 } };
  assert.equal(nextRunUses(first), "first");
  assert.equal(allowanceWords(first), "Your free analysis: available");
  const spent = { ...first, first: { allowance: 1, used: 1 } };
  assert.equal(nextRunUses(spent), "none");
  assert.equal(analysesLeft(spent), 0);
  assert.equal(allowanceWords(spent), "Your free analysis: used");
  assert.equal(nextRunUses({ ...spent, credits: 2 }), "single");
  assert.equal(allowanceWords({ ...spent, credits: 2 }), "Your free analysis: used · 2 single analyses left");
  const plan = { used: 7, limit: 20, resetsOn: "2026-12-30", plan: "plan" as const };
  assert.equal(nextRunUses(plan), "plan");
  assert.equal(nextRunUses({ used: 18, limit: 200 }), "month");
  assert.equal(allowanceWords(plan), "7 of 20 this cycle, renews December 30");
  assert.equal(allowanceWords({ used: 18, limit: 200, resetsOn: "2027-01-01" }, true), "18 of 200 this month (admin)");
  assert.equal(allowanceWords({ ...first, first: { allowance: 3, used: 1 } }), "Your free analyses: 2 of 3 available");
  // An admin set no free analysis: nothing is said to be "used" that never was.
  assert.equal(allowanceWords({ ...first, first: { allowance: 0, used: 0 } }), "Full analyses are paid");
});

test("how to continue: the offers with their prices, open or not yet", () => {
  const offers: Offers = { href: "/app/billing", report: { price: "$12", analyses: 1 }, plan: { price: "$79", analyses: 20 }, open: true, test: false };
  assert.equal(offerWords(offers), " Choose how to continue under Plan & billing: a single listing analysis for $12, or the monthly plan, $79 for 20 analyses each billing cycle.");
  assert.equal(offerWords({ ...offers, open: false }), " Choose how to continue: a single listing analysis for $12, or the monthly plan, $79 for 20 analyses each billing cycle. Buying is not open yet; it will be under Plan & billing.");
  assert.match(offerWords({ ...offers, test: true }), /\(test mode: no real money\)\.$/);
  assert.equal(offerWords({ ...offers, plan: null }), " Choose how to continue under Plan & billing: a single listing analysis for $12.");
  assert.equal(offerWords(undefined), "");
});

test("the month and the day are calendar ones, in UTC", () => {
  const late = at("2026-11-30T23:59:59.000Z");
  assert.equal(monthStart(late).toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(nextMonthStart(late).toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(nextMonthStart(at("2026-12-15T10:00:00.000Z")).toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(dayStart(late).toISOString(), "2026-11-30T00:00:00.000Z");
});

test("a person gets their monthly allowance and then is told when it starts again", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ monthlyAnalyses: 2, analysesPerWindow: 99 });
  const first = await admit(store, l, { userId: "ann", kind: "analyze", at: at("2026-11-10T10:00:00Z") });
  if (first.ok) await store.finish(first.runId, { status: "ok" });
  const second = await admit(store, l, { userId: "ann", kind: "analyze", at: at("2026-11-11T10:00:00Z") });
  if (second.ok) await store.finish(second.runId, { status: "ok" });
  assert.equal(first.ok && second.ok, true);
  assert.deepEqual(second.usage, { used: 2, limit: 2, resetsOn: "2026-12-01" });

  const third = await admit(store, l, { userId: "ann", kind: "analyze", at: at("2026-11-12T10:00:00Z") });
  assert.equal(third.ok, false);
  assert.equal(!third.ok && third.reason, "monthly");
  assert.match(!third.ok ? third.message : "", /all 2 analyses for this month.*December 1/);
  assert.equal(third.usage.used, 2);
  // Turned away, it left nothing behind.
  assert.equal(store.runs.length, 2);

  // Someone else is not affected, and neither is next month.
  assert.equal((await admit(store, l, { userId: "bob", kind: "analyze", at: at("2026-11-12T10:00:00Z") })).ok, true);
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: at("2026-12-01T00:00:01Z") })).ok, true);
});

test("only runs that gave a result count against the allowance (2026-12-01): a failure is RenoFlip's, not the person's", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ monthlyAnalyses: 2, analysesPerWindow: 99 });
  const when = at("2026-11-10T10:00:00Z");
  for (const status of ["free", "free", "free", "failed", "ok"] as const) {
    const gate = await admit(store, l, { userId: "ann", kind: "analyze", at: when });
    assert.equal(gate.ok, true, status);
    if (gate.ok) await store.finish(gate.runId, { status });
  }
  // Three attempts the AI never answered, one it answered that then failed, one with a result: one used.
  assert.equal((await usageSummary(store, l, "ann", when)).used, 1);
});

test("a run that never said how it ended counts while it could still be going, and not after", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ monthlyAnalyses: 5 });
  const t0 = at("2026-11-10T10:00:00Z");
  // Admitted, and then the function died: the row stays "started".
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: t0 })).ok, true);
  assert.equal((await usageSummary(store, l, "ann", new Date(t0.getTime() + 60_000))).used, 1);
  const later = new Date(t0.getTime() + (STARTED_COUNTS_FOR_MINUTES + 1) * 60_000);
  assert.equal((await usageSummary(store, l, "ann", later)).used, 0);
  // The same for everyone's daily ceiling.
  const tight = limits({ dailyAnalysesAll: 1 });
  assert.equal((await admit(store, tight, { userId: "bob", kind: "analyze", at: later })).ok, true);
});

test("when the count cannot be taken, the run is taken back and nobody's month is touched", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ monthlyAnalyses: 5 });
  const when = at("2026-11-10T10:00:00Z");
  const counts = store.counts.bind(store);
  store.counts = async () => {
    throw new Error("database hiccup");
  };
  for (let i = 0; i < 8; i++) await assert.rejects(admit(store, l, { userId: "ann", kind: "analyze", at: when }), /database hiccup/);
  store.counts = counts;
  assert.equal(store.runs.length, 0);
  // Eight failed tries later, the allowance is whole.
  const gate = await admit(store, l, { userId: "ann", kind: "analyze", at: when });
  assert.equal(gate.ok, true);
  assert.equal(gate.usage.used, 1);
});

test("the short window limits how fast one person's analyses reach the AI, and lets them back in after", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ analysesPerWindow: 2, windowMinutes: 10 });
  const t0 = at("2026-11-10T10:00:00Z").getTime();
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0) })).ok, true);
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0 + 60_000) })).ok, true);
  const fast = await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0 + 120_000) });
  assert.equal(!fast.ok && fast.reason, "window");
  assert.equal(!fast.ok && fast.retryAfterSeconds, 600);
  assert.match(!fast.ok ? fast.message : "", /2 analyses in 10 minutes/);
  // The month reads what they really used, not the attempt that was turned away.
  assert.equal(fast.usage.used, 2);
  // A turned-away attempt does not extend the wait.
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0 + 10 * 60_000 + 1_000) })).ok, true);
});

test("tries that never reach the AI do not use up the analysis window; they have a wider one of their own", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ analysesPerWindow: 2, attemptsPerWindow: 5 });
  const t0 = at("2026-11-10T10:00:00Z").getTime();
  // Four pasted links that turned out blocked, a minute apart.
  for (let i = 0; i < 4; i++) {
    const gate = await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0 + i * 60_000) });
    assert.equal(gate.ok, true, `blocked try ${i + 1}`);
    if (gate.ok) await store.finish(gate.runId, { status: "free" });
  }
  // The real analysis after them still goes through.
  const real = await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0 + 4 * 60_000) });
  assert.equal(real.ok, true);
  if (real.ok) await store.finish(real.runId, { status: "ok" });
  // But tries are not endless either, and the words say tries, not analyses.
  const sixth = await admit(store, l, { userId: "ann", kind: "analyze", at: new Date(t0 + 5 * 60_000) });
  assert.equal(!sixth.ok && sixth.reason, "window");
  assert.match(!sixth.ok ? sixth.message : "", /a lot of tries in 10 minutes/);
  assert.equal(sixth.usage.used, 1);
});

test("everyone together cannot pass the daily ceiling", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ dailyAnalysesAll: 2 });
  const when = at("2026-11-10T10:00:00Z");
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: when })).ok, true);
  assert.equal((await admit(store, l, { userId: "bob", kind: "analyze", at: when })).ok, true);
  const cy = await admit(store, l, { userId: "cy", kind: "analyze", at: when });
  assert.equal(!cy.ok && cy.reason, "daily");
  // The message says it is everyone's day, and when it opens again: the day is UTC's, so "tomorrow" would mislead.
  assert.equal(!cy.ok && cy.message, "RenoFlip has run all the full analyses it allows in one day, for everyone together. It opens again in about 14 hours. Quick numbers and your saved deals still work.");
  assert.equal(hoursUntil(at("2026-11-11T00:00:00Z"), at("2026-11-10T23:40:00Z")), "under an hour");
  assert.equal(hoursUntil(at("2026-11-11T00:00:00Z"), at("2026-11-10T23:00:00Z")), "about 1 hour");
  // The default ceiling since sign-ups opened (2026-11-29): 60 a day, everyone together.
  assert.equal(DEFAULT_LIMITS.dailyAnalysesAll, 60);
  assert.equal((await admit(store, l, { userId: "cy", kind: "analyze", at: at("2026-11-11T00:00:01Z") })).ok, true);
});

test("a burst of requests at once is never let through past the limit", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ monthlyAnalyses: 3, analysesPerWindow: 99, attemptsPerWindow: 99 });
  const when = at("2026-11-10T10:00:00Z");
  const gates = await Promise.all(Array.from({ length: 10 }, () => admit(store, l, { userId: "ann", kind: "analyze", at: when })));
  assert.ok(gates.filter((g) => g.ok).length <= 3);
  assert.ok((await usageSummary(store, l, "ann", when)).used <= 3);
});

test("Quick Numbers has a rate limit of its own and never touches the monthly allowance", async () => {
  const store = new MemoryUsageStore();
  const l = limits({ quickPerWindow: 2, monthlyAnalyses: 1 });
  const when = at("2026-11-10T10:00:00Z");
  assert.equal((await admit(store, l, { userId: "ann", kind: "quick", at: when })).ok, true);
  assert.equal((await admit(store, l, { userId: "ann", kind: "quick", at: when })).ok, true);
  const third = await admit(store, l, { userId: "ann", kind: "quick", at: when });
  assert.equal(!third.ok && third.reason, "window");
  assert.equal((await usageSummary(store, l, "ann", when)).used, 0);
  // ...and the quick runs do not eat the analysis window either.
  assert.equal((await admit(store, l, { userId: "ann", kind: "analyze", at: when })).ok, true);
});

test("a limit of zero is an off switch", async () => {
  const store = new MemoryUsageStore();
  const gate = await admit(store, limits({ monthlyAnalyses: 0 }), { userId: "ann", kind: "analyze", at: at("2026-11-10T10:00:00Z") });
  assert.equal(gate.ok, false);
  assert.equal(store.runs.length, 0);
});
