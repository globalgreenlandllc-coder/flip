import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { METHOD } from "./method.ts";
import { REAL_SALES_CONFIG, REAL_SALES_TIERS } from "../engine/defaults.ts";
import { REPAIR_RECIPES, RESEARCHED_LIST } from "../engine/prices.ts";
import { TYPICAL_FOR_EVERYONE } from "../engine/money.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");

test("the methodology page's figures are the code's own lines", () => {
  // The most photos an analysis reads.
  assert.ok(read("lib", "vision", "analyze-photos.ts").includes(`export const MAX_PHOTOS = ${METHOD.photos};`), "MAX_PHOTOS");
  // The confidence rule: MEDIUM needs that many comparable sales, that close together, within the first search step.
  const arv = read("lib", "engine", "arv.ts");
  assert.ok(arv.includes(`if (n >= ${METHOD.medium.comps} && spreadPct < ${METHOD.medium.spread} && tierIndex <= 2) return "MEDIUM";`), "the MEDIUM rule changed");
  // HIGH needs every comparable sale's condition to be known, which a public record never says: the page says no estimate on public records is High today.
  assert.ok(arv.includes(`if (n >= 8 && spreadPct < 0.1 && tierIndex <= 1) return conditionKnown ? "HIGH" : "MEDIUM";`), "the HIGH rule changed");
  assert.ok(read("lib", "data", "rentcast.ts").includes(`condition: "unknown"`), "a public record's sale is no longer of unknown condition");
  // The resale range.
  assert.ok(arv.includes(`weightedPercentile(weighted, ${METHOD.range.low})`) && arv.includes(`weightedPercentile(weighted, ${METHOD.range.high})`), "the range's percentiles changed");
  // The verdict's nine cases, and their far corner.
  const deal = read("lib", "engine", "deal.ts");
  assert.ok(deal.includes(`const ARV_SHOCKS = [0, -0.05, -${METHOD.stress.resale}];`) && deal.includes(`const REHAB_SHOCKS = [0, 0.1, ${METHOD.stress.work}];`), "the stress cases changed");
  assert.equal(METHOD.stress.cases, 3 * 3);
  // The five levels of overall condition the reading gives.
  const levels = /overallCondition: z\.enum\(\[([^\]]+)\]\)/.exec(read("lib", "vision", "schema.ts"))?.[1].split(",").length;
  assert.equal(levels, METHOD.conditions, "the reading's levels of overall condition changed");
  // The least and the most a job estimated from the living area is sized at.
  const prices = read("lib", "engine", "prices.ts");
  const z = METHOD.sizing;
  assert.ok(prices.includes(`windows: Math.min(${z.windowsMax}, Math.max(${z.windowsMin}, Math.round(sqft / SQFT_PER_WINDOW))),`), "how windows are sized changed");
  assert.ok(prices.includes(`roofSquares: Math.max(${z.roofSquaresMin}, Math.ceil((sqft * ROOF_FACTOR) / 100)),`), "how a roof is sized changed");
  assert.ok(prices.includes(`sidingSqft: Math.max(${z.sidingSqftMin}, Math.round((sqft * SIDING_FACTOR) / 10) * 10),`), "how siding is sized changed");
  // When a comparable sale is called old, and how long an answer is kept.
  assert.ok(read("lib", "engine", "evaluate.ts").includes(`const STALE_AFTER_MONTHS = ${METHOD.staleMonths};`), "STALE_AFTER_MONTHS");
  const house = read("lib", "data", "house-data.ts");
  assert.ok(house.includes(`const PROPERTY_KEPT_DAYS = ${METHOD.kept.record};`) && house.includes(`const SALES_KEPT_DAYS = ${METHOD.kept.sales};`), "how long an answer is kept changed");
});

test("what the page reads straight from the engine is what it says it is", () => {
  // The three searches for sold homes are the engine's third, fourth and fifth tier, each wider than the last, and the
  // first of them is where a MEDIUM value's comparable sales must lie (tierIndex <= 2).
  // The page names all five cuts: the first three inside the first request (1 mile, 12 months), then the two wider ones.
  assert.equal(REAL_SALES_TIERS.length, 5);
  assert.ok(REAL_SALES_TIERS[0].radiusMiles <= REAL_SALES_TIERS[2].radiusMiles && REAL_SALES_TIERS[1].radiusMiles <= REAL_SALES_TIERS[2].radiusMiles && REAL_SALES_TIERS[0].months < REAL_SALES_TIERS[1].months && REAL_SALES_TIERS[1].months < REAL_SALES_TIERS[2].months);
  const steps = REAL_SALES_TIERS.slice(2);
  assert.equal(steps.length, 3);
  assert.ok(read("lib", "data", "house-data.ts").includes("const STEPS = [2, 3, 4].map("), "the search steps changed");
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].radiusMiles > steps[i - 1].radiusMiles && steps[i].months > steps[i - 1].months && steps[i].sqftTolerance > steps[i - 1].sqftTolerance);
  assert.deepEqual(REAL_SALES_TIERS[2], steps[0]);
  // Real sold prices are used as they were: no adjustment for time.
  assert.equal(REAL_SALES_CONFIG.monthlyAppreciation, 0);
  // The fewest comparable sales before the search widens is the fewest a MEDIUM value needs.
  assert.equal(REAL_SALES_CONFIG.minComps, METHOD.medium.comps);
  assert.ok(REAL_SALES_CONFIG.maxComps >= REAL_SALES_CONFIG.minComps && REAL_SALES_CONFIG.grossAdjustmentCap > 0 && REAL_SALES_CONFIG.grossAdjustmentCap < 1);
});

test("the public pages describe the itemised deal math: they stand only while everyone gets the itemised typical numbers", () => {
  // /methodology's "The deal math", the flip calculator ("the same deal math a result uses") and the guide all describe
  // costs on lines of their own, worked from TYPICAL_MONEY. With this switch off, a person without saved numbers gets
  // the six rough numbers instead (lib/numbers/terms.ts), and those pages would be describing something a result does
  // not do: rewrite them before turning it off.
  assert.equal(TYPICAL_FOR_EVERYONE, true, "TYPICAL_FOR_EVERYONE is off: /methodology, /house-flipping-calculator and the guide describe the itemised numbers");
  // The flat jobs the pages name as flat are flat in the list, at both levels where they say both.
  const unit = (id: string) => RESEARCHED_LIST.rows.find((r) => r.id === id)?.unit;
  for (const id of ["kitchen.refresh", "kitchen.replace", "exterior.refresh", "landscaping.refresh", "landscaping.replace", "windows.refresh", "roof.refresh", "electrical.refresh", "electrical.replace", "plumbing.refresh", "plumbing.replace", "hvac.refresh", "hvac.replace"]) assert.equal(unit(id), "flat", id);
  // …and the ones they say are sized from the house are.
  assert.deepEqual([unit("windows.replace"), unit("roof.replace"), unit("exterior.replace"), unit("basement.refresh"), unit("basement.replace"), unit("baths.refresh"), unit("baths.replace"), unit("flooring.refresh"), unit("flooring.replace"), unit("paint.refresh")], ["window", "square", "siding", "basement", "basement", "bath", "bath", "sqft", "sqft", "sqft"]);
});

test("the photo reading names a need for each of the page's twelve parts of a house", () => {
  const schema = read("lib", "vision", "schema.ts");
  const parts = ["kitchen", "baths", "flooring", "paint", "exterior", "landscaping", "windows", "roof", "electrical", "plumbing", "hvac", "basement"];
  assert.equal(parts.length, METHOD.categories);
  for (const p of parts) assert.ok(new RegExp(`\\b${p}: NeedSchema`).test(schema), `${p} is not a part the reading names`);
  assert.equal((schema.match(/: NeedSchema/g) ?? []).length, METHOD.categories, "the reading names another number of parts");
  // The heaviest repair recipe touches all but the basement: the list of parts is the price list's own.
  assert.ok(REPAIR_RECIPES.distressed.jobs.every(([key]) => parts.includes(key)));
});
