import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTIMATES_LINE, LEGAL_PAGES, SIGN_IN_WORDS, authLocalization, authPoints, freePlanLine, realResultLine, signUpSteps, signUpWords } from "./copy.ts";
import { DEFAULT_FIRST_ANALYSES, limitsFromEnv } from "../usage/limits.ts";

test("the sign-up words say the free first analysis that is enforced (2026-12-01)", () => {
  assert.equal(limitsFromEnv({}).first, DEFAULT_FIRST_ANALYSES);
  assert.equal(freePlanLine(limitsFromEnv({}).first!), "Create your account to analyze one property listing. No credit card required.");
  assert.equal(freePlanLine(limitsFromEnv({ FLIP_FREE_ANALYSES: "3" }).first!), "Create your account to analyze 3 property listings. No credit card required.");
  // None free: no analysis is promised.
  assert.equal(freePlanLine(0), "Create your account. No credit card required.");
  assert.deepEqual(signUpWords(1), { title: "Analyze your first listing free.", subtitle: "Create your account to analyze one property listing. No credit card required." });
  assert.equal(signUpWords(0).title, "Create your account");
  // There is no free month any more: never "a month", never a beta.
  for (const n of [0, 1, 3]) assert.doesNotMatch(JSON.stringify(signUpWords(n)), /a month|beta|free plan/i);
});

test("the three points say only what the deployment does", () => {
  const all = authPoints({ finder: true, pictures: true });
  assert.equal(all.length, 3);
  assert.match(all[0].text, /ZIP codes/);
  assert.match(all[1].text, /what to offer, what to renovate, what you put in and what you would make/i);
  assert.match(all[2].text, /AI concept picture/);
  // No real sold prices connected: no deal finder, so no ZIP codes.
  const bare = authPoints({ finder: false, pictures: false });
  assert.equal(bare.length, 3);
  assert.doesNotMatch(JSON.stringify(bare), /ZIP|Find deals|AI|picture/);
  // Pictures off alone: the finder is still said, the pictures are not.
  assert.match(authPoints({ finder: true, pictures: false })[0].text, /ZIP codes/);
  assert.doesNotMatch(JSON.stringify(authPoints({ finder: true, pictures: false })), /AI|picture/);
  for (const d of [true, false]) for (const p of [true, false]) assert.doesNotMatch(JSON.stringify(authPoints({ finder: d, pictures: p })), /beta|guarantee|appraisal/i);
});

test("the three steps after signing up", () => {
  assert.deepEqual(signUpSteps({ finder: true }), ["Create your account", "Paste a listing or pick ZIP codes", "See the numbers"]);
  assert.deepEqual(signUpSteps({ finder: false }), ["Create your account", "Paste a listing or add photos", "See the numbers"]);
});

test("the estimates line stays, and the sign pages link the policy pages that exist", () => {
  assert.match(ESTIMATES_LINE, /^Estimates, not appraisals\./);
  assert.deepEqual(LEGAL_PAGES, { terms: "/terms", privacy: "/privacy", refunds: "/refunds" });
});

test("the first step's heading is given to Clerk as its own words, with the free analyses' number that is enforced: sign-up offers one listing free, no card", () => {
  const n = limitsFromEnv({ FLIP_FREE_ANALYSES: "1" }).first!;
  const words = authLocalization(n);
  assert.deepEqual(words.signIn.start, { title: "Welcome back", subtitle: "Sign in to your workspace and your deals." });
  assert.deepEqual(words.signUp.start, { title: "Analyze your first listing free.", subtitle: "Create your account to analyze one property listing. No credit card required." });
  // Nothing about a month: there is no free month any more.
  assert.doesNotMatch(JSON.stringify(words.signUp.start), /month/);
  // The page shows the same words while the form loads: one source for both.
  assert.deepEqual(words.signIn.start, { ...SIGN_IN_WORDS });
  assert.deepEqual(words.signUp.start, signUpWords(n));
  // Only the first step's two lines of each form are replaced: every other step, and what Clerk shows when sign-ups
  // are restricted or on a waitlist, keeps Clerk's own words.
  assert.deepEqual(Object.keys(words).sort(), ["signIn", "signUp"]);
  for (const form of [words.signIn, words.signUp]) {
    assert.deepEqual(Object.keys(form), ["start"]);
    assert.deepEqual(Object.keys(form.start).sort(), ["subtitle", "title"]);
  }
});

test("the line on what a real result is promises no more than an estimate", () => {
  assert.match(realResultLine({ finder: true }), /^A result on a real house is an estimate, built on real sold prices/);
  assert.match(realResultLine({ finder: false }), /^A result on a real house is an estimate; on this site its resale numbers rest on demo sales\.$/);
  for (const finder of [true, false]) assert.doesNotMatch(realResultLine({ finder }), /accurate|guarantee|appraisal|\bGO\b/i);
});
