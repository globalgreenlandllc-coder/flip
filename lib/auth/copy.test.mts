import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTIMATES_LINE, LEGAL_PAGES, authPoints, freePlanLine, signUpSteps } from "./copy.ts";
import { DEFAULT_LIMITS, limitsFromEnv } from "../usage/limits.ts";

test("the free plan's number is the number that is enforced", () => {
  assert.equal(freePlanLine(limitsFromEnv({}).monthlyAnalyses), `Free plan: ${DEFAULT_LIMITS.monthlyAnalyses} full analyses a month. No card needed.`);
  assert.equal(freePlanLine(limitsFromEnv({ FLIP_MONTHLY_ANALYSES: "3" }).monthlyAnalyses), "Free plan: 3 full analyses a month. No card needed.");
  assert.equal(freePlanLine(1), "Free plan: 1 full analysis a month. No card needed.");
  // Analyses switched off: no number is promised.
  assert.equal(freePlanLine(limitsFromEnv({ FLIP_MONTHLY_ANALYSES: "0" }).monthlyAnalyses), "Free to start. No card needed.");
  assert.doesNotMatch(freePlanLine(5), /beta/i);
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

test("the estimates line stays, and no Terms or Privacy page is linked before it exists", () => {
  assert.match(ESTIMATES_LINE, /^Estimates, not appraisals\./);
  assert.equal(LEGAL_PAGES, null);
});
