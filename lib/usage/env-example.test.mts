import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_ADMIN_MONTHLY_ANALYSES, DEFAULT_FIRST_ANALYSES, DEFAULT_LIMITS, limitsFor, limitsFromEnv } from "./limits.ts";
import { DEFAULT_PICTURE_LIMITS, pictureLimitsFromEnv } from "./pictures.ts";
import { DEFAULT_DATA_BUDGET, dataBudgetFromEnv } from "../data/budget.ts";

/**
 * .env.example calls its numbers "the defaults". They went stale once (the review of 2026-11-29: 40 analyses a month
 * and 150 a day in the file, 5 and 60 in the code), so they are read here and compared with the code.
 */
const example = Object.fromEntries(
  readFileSync(new URL("../../.env.example", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);

test(".env.example states the limits the code has by default", () => {
  // Every limit the file names is one the code reads, with the code's own default.
  const limits = { FLIP_FREE_ANALYSES: DEFAULT_FIRST_ANALYSES, FLIP_ANALYSES_PER_10_MIN: DEFAULT_LIMITS.analysesPerWindow, FLIP_ATTEMPTS_PER_10_MIN: DEFAULT_LIMITS.attemptsPerWindow, FLIP_QUICK_PER_10_MIN: DEFAULT_LIMITS.quickPerWindow, FLIP_DAILY_ANALYSES_ALL: DEFAULT_LIMITS.dailyAnalysesAll };
  const pictures = { FLIP_MONTHLY_PICTURES: DEFAULT_PICTURE_LIMITS.monthlyPictures, FLIP_MONTHLY_STAGING: DEFAULT_PICTURE_LIMITS.monthlyStaging, FLIP_DAILY_PICTURES_ALL: DEFAULT_PICTURE_LIMITS.dailyAll };
  const budget = { FLIP_RENTCAST_REQUESTS: DEFAULT_DATA_BUDGET.requests, FLIP_RENTCAST_PER_PERSON: DEFAULT_DATA_BUDGET.perPerson };
  for (const [name, value] of Object.entries({ ...limits, ...pictures, ...budget, FLIP_ADMIN_MONTHLY_ANALYSES: DEFAULT_ADMIN_MONTHLY_ANALYSES })) {
    assert.equal(example[name], String(value), name);
  }
  // And set as the file has them, the code ends up exactly where it is with nothing set.
  assert.deepEqual(limitsFromEnv(example), limitsFromEnv({}));
  // The old free month is not in the file any more: it is not read.
  assert.equal(example.FLIP_MONTHLY_ANALYSES, undefined);
  assert.deepEqual(pictureLimitsFromEnv(example), { ...DEFAULT_PICTURE_LIMITS, refusalsPerDay: DEFAULT_PICTURE_LIMITS.refusalsPerDay });
  assert.deepEqual(dataBudgetFromEnv(example), DEFAULT_DATA_BUDGET);
  assert.deepEqual(limitsFor(limitsFromEnv(example), true, example), limitsFor(limitsFromEnv({}), true, {}));
});

test("the defaults (2026-12-01): no free month, the first analysis free once, 60 a day for everyone, and a lookup budget that costs nothing on any plan", () => {
  assert.deepEqual([DEFAULT_LIMITS.monthlyAnalyses, DEFAULT_FIRST_ANALYSES, DEFAULT_LIMITS.dailyAnalysesAll, DEFAULT_PICTURE_LIMITS.dailyAll], [0, 1, 60, 200]);
  assert.deepEqual([DEFAULT_DATA_BUDGET.requests, DEFAULT_DATA_BUDGET.perPerson], [40, 30]);
});
