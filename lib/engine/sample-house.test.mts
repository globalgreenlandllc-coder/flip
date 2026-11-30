import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MARKET_CONFIG } from "./defaults.ts";
import { advisedChoices, renovationBasis, scopePlan } from "./renovation.ts";
import { HERO_NEEDS, HERO_SPOTS, heroFindings } from "./sample-house.ts";

/** The planner's own answer for the sample's needs at a resale value, worked here apart from heroFindings. */
function planAt(arv: number) {
  const basis = renovationBasis({
    subject: { id: "t", lat: 0, lng: 0, submarket: "t", sqft: 1_480, lotSqft: null, beds: 3, baths: 1, yearBuilt: 1962, garage: null, condition: "dated" },
    currentCondition: "dated",
    needs: HERO_NEEDS,
    arvPoint: arv,
    ceiling: null,
    config: DEFAULT_MARKET_CONFIG,
  });
  return scopePlan(basis, advisedChoices(basis), { mode: "advise" });
}

test("the picture's spots: five of them, each inside the picture, each on a line a plan has", () => {
  assert.deepEqual(HERO_SPOTS.map((s) => s.id), ["roof", "siding", "entry", "windows", "yard"]);
  for (const s of HERO_SPOTS) {
    assert.ok(s.x > 4 && s.x < 96 && s.y > 4 && s.y < 96, `${s.id} stands inside the picture`);
    assert.ok(HERO_NEEDS[s.line] === "refresh" || HERO_NEEDS[s.line] === "replace", `${s.id}: the sample reading says its line needs work`);
    assert.ok(s.shows.length > 10 && !/\$|\d{3}/.test(s.shows), `${s.id}: the reading holds no money and no figure`);
  }
  // Only the front door borrows a line: every other spot has a line of its own, and no two spots share one as their own.
  const own = HERO_SPOTS.filter((s) => s.own).map((s) => s.line);
  assert.equal(new Set(own).size, own.length);
  assert.deepEqual(HERO_SPOTS.filter((s) => !s.own).map((s) => s.id), ["entry"]);
});

test("every cost on the picture is the planner's: the line's own likely cost and range, at any resale value", () => {
  for (const arv of [250_000, 410_000, 595_000, 635_000, 655_000, 900_000, 1_600_000]) {
    const plan = planAt(arv);
    for (const f of heroFindings(arv)) {
      const item = plan.items.find((i) => i.key === f.line)!;
      assert.equal(f.lineLabel, item.label);
      assert.equal(f.reason, item.reason);
      if (item.costLikely > 0) assert.deepEqual(f.cost, { likely: item.costLikely, low: item.costLow, high: item.costHigh });
      else assert.equal(f.cost, null, `${f.id} at ${arv}: a line the plan spends nothing on shows no number`);
    }
  }
});

test("at the sample deal's resale values the plan does the work at every spot, and says what it does", () => {
  for (const arv of [595_000, 635_000, 655_000]) {
    const found = heroFindings(arv);
    assert.equal(found.length, 5);
    for (const f of found) {
      assert.ok(f.cost && f.cost.low <= f.cost.likely && f.cost.likely <= f.cost.high && f.cost.low > 0, `${f.id}: a cost with its range`);
      assert.match(f.action, /^(Refresh|Replace|Required work)$/);
      assert.match(f.does, /^(Refresh the|Replace the|Required work on the) [a-z /]+\.$/);
      assert.ok(f.reason.length > 10);
    }
    // The door is counted in the exterior line: the same line, the same cost, as the siding's spot.
    const by = Object.fromEntries(found.map((f) => [f.id, f]));
    assert.deepEqual(by.entry.cost, by.siding.cost);
    assert.equal(by.entry.lineLabel, by.siding.lineLabel);
  }
});

test("where the block would not pay for a line, the spot shows what the planner says and no number", () => {
  // A resale value so low that a refresh costs more than it adds: the planner skips the discretionary lines.
  const found = heroFindings(60_000);
  const yard = found.find((f) => f.id === "yard")!;
  assert.equal(yard.cost, null);
  assert.equal(yard.action, "Leave as it is");
  assert.equal(yard.does, "Leave the landscaping as it is.");
  // The roof is a system: required whatever the resale, so it keeps its cost.
  assert.ok(found.find((f) => f.id === "roof")!.cost);
});

test("the kitchen comparison: both ways priced by the planner, and its pick the one that nets more", async () => {
  const { kitchenOptions } = await import("./sample-house.ts");
  const { DEFAULT_RENOVATION_COSTS } = await import("./renovation.ts");
  const mid = ([lo, hi]: [number, number]) => (lo + hi) / 2;
  for (const arv of [450_000, 595_000, 635_000, 655_000, 900_000]) {
    const k = kitchenOptions(arv);
    const c = DEFAULT_RENOVATION_COSTS.kitchen;
    assert.deepEqual(k.refresh, { option: "refresh", likely: mid(c.refresh), low: c.refresh[0], high: c.refresh[1] });
    assert.deepEqual(k.replace, { option: "replace", likely: mid(c.replace), low: c.replace[0], high: c.replace[1] });
    // The planner's own rule for a kitchen that needs a full replace, worked here apart.
    const basis = renovationBasis({ subject: { id: "t", lat: 0, lng: 0, submarket: "t", sqft: 1_480, lotSqft: null, beds: 3, baths: 1, yearBuilt: 1962, garage: null, condition: "dated" }, currentCondition: "dated", needs: { ...HERO_NEEDS, kitchen: "replace" }, arvPoint: arv, ceiling: null, config: DEFAULT_MARKET_CONFIG });
    const full = c.share * basis.uplift;
    assert.equal(k.advised, full - mid(c.replace) >= full * c.refreshCapture - mid(c.refresh) ? "replace" : "refresh", `at ${arv}`);
  }
  // At the sample deal's resale values the plan picks the refresh: it leaves more than a full replace there.
  for (const arv of [595_000, 635_000, 655_000]) assert.equal(kitchenOptions(arv).advised, "refresh");
});

test("one place says what the costs are: the planner's placeholder rates, not quotes", async () => {
  const { SAMPLE_COST_WORDS } = await import("./sample-house.ts");
  assert.match(SAMPLE_COST_WORDS, /^placeholder contractor rates/);
  assert.match(SAMPLE_COST_WORDS, /not quotes$/);
});
