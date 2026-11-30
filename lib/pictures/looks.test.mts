import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate } from "../engine/index.ts";
import { generateMarketData } from "../engine/synthetic.ts";
import { costOnlyPlan, planRenovation, type CategoryKey, type CategoryNeeds, type RenovationPlan } from "../engine/renovation.ts";
import { ownPlan, ownResaleReport, type NoSalesBase } from "../engine/own-resale.ts";
import { rehabFromCondition } from "../engine/index.ts";
import type { PropertyFacts } from "../engine/types.ts";
import { liveNumbers, studioBase, type StudioInputs } from "../engine/studio.ts";
import { advisorBase, advisorLive, applyWholeScope, changeScope, cleanAdvisor, defaultAdvisor, estimateFor, scopeCost, scopeOf, type AdvisorBase, type AdvisorState } from "../engine/advisor.ts";
import { roomLines, type RoomKind } from "../engine/rooms.ts";
import type { Report } from "../engine/types.ts";
import { buildPicturePrompt, pictureSignature } from "./prompt.ts";
import { linesNeedingWork, lookInPlan, planLines, roomLooks, type LooksAdvisor, type RoomLook } from "./looks.ts";

const ASOF = "2026-09-01";
const NEEDS: CategoryNeeds = { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "replace", landscaping: "refresh", windows: "replace", roof: "replace", electrical: "none", plumbing: "unknown", hvac: "none", basement: "replace" };

/** An analysis as the analyze route works it (the same as the advisor's own tests). */
function analysis(opts: { seed?: number; needs?: CategoryNeeds; asking?: number } = {}): { report: Report; plan: RenovationPlan } {
  const { subject, sales } = generateMarketData({ seed: opts.seed ?? 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: opts.asking ?? 420_000 } });
  const plan = planRenovation({ subject, currentCondition: subject.condition, needs: opts.needs ?? NEEDS, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG });
  const report = evaluate({
    subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG,
    deal: { ...DEFAULT_DEAL_TERMS, askingPrice: opts.asking ?? 420_000, rehab: plan.rehab.likely },
    resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] },
  });
  return { report, plan };
}

function studioOf(a: { report: Report; plan: RenovationPlan }): { base: AdvisorBase; inputs: StudioInputs } {
  const s = studioBase(a.report);
  if (!s.editable) throw new Error("not editable");
  const r = advisorBase(a.report, a.plan, s);
  if (!r.ok) throw new Error(`no advisor: ${r.why}`);
  return { base: r.base, inputs: s.inputs };
}

/** The advisor as the screen hands it to the looks, at a state. */
function at(base: AdvisorBase, inputs: StudioInputs, state: AdvisorState, asking = 420_000): LooksAdvisor {
  return { base, state, inputs, now: advisorLive(base, inputs, state, asking), asking };
}

const byId = (looks: RoomLook[], id: RoomLook["id"]) => looks.find((l) => l.id === id);
const sum = (n: number[]) => n.reduce((s, v) => s + v, 0);
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

test("looks: a kitchen that needs work offers Cosmetic (every needing line refreshed) and Full remodel (each brought to par: replaced where it needs it)", () => {
  const a = analysis();
  const { base, inputs } = studioOf(a);
  const looks = roomLooks("kitchen", a.plan, at(base, inputs, defaultAdvisor(base)));
  const cosmetic = byId(looks, "cosmetic")!;
  const full = byId(looks, "full")!;
  assert.deepEqual(cosmetic.lines, [{ key: "kitchen", work: "refresh" }, { key: "flooring", work: "refresh" }, { key: "paint", work: "refresh" }]);
  // The kitchen and the floors need a full replace; a refresh brings the paint to par, so a full remodel repaints it.
  assert.deepEqual(full.lines, [{ key: "kitchen", work: "replace" }, { key: "flooring", work: "replace" }, { key: "paint", work: "refresh" }]);
  assert.equal(cosmetic.label, "Refreshed");
  assert.equal(full.label, "Remodeled");
  assert.notEqual(cosmetic.signature, full.signature);
  // Each look is something the picture service can be asked for, from fixed wording.
  for (const l of looks) assert.match(buildPicturePrompt({ kind: "kitchen", mode: "renovate", lines: l.lines })!, /^WORK: Kitchen, /);
  assert.deepEqual(cosmetic.work.map((w) => `${w.label}: ${w.work}`), ["Kitchen: refresh", "Floors: refresh", "Paint: refresh"]);
});

test("looks: exactly one look is the plan's; \"Your plan\" is its own look only when the plan is neither Cosmetic nor Full", () => {
  const a = analysis();
  const { base, inputs } = studioOf(a);
  for (const kind of ["kitchen", "bathroom", "exterior", "bedroom", "basement"] as RoomKind[]) {
    const state = defaultAdvisor(base);
    const looks = roomLooks(kind, a.plan, at(base, inputs, state));
    const drawsNow = planLines(kind, advisorLive(base, inputs, state).plan);
    assert.equal(looks.filter((l) => l.inPlan).length, drawsNow.length > 0 ? 1 : 0, `${kind}: one look in the plan`);
    const mine = lookInPlan(looks);
    if (mine) assert.equal(mine.signature, pictureSignature("renovate", drawsNow), `${kind}: the plan's look draws the plan's work`);
    const plan = byId(looks, "plan");
    if (plan) assert.ok(![byId(looks, "cosmetic")?.signature, byId(looks, "full")?.signature].includes(plan.signature), `${kind}: "Your plan" only when it is neither`);
  }
  // The kitchen's plan here mixes levels (the analysis replaces what pays and refreshes the rest).
  const kitchen = roomLooks("kitchen", a.plan, at(base, inputs, defaultAdvisor(base)));
  const cosmeticAll = applyWholeScope(base, defaultAdvisor(base), byId(kitchen, "cosmetic")!.choices ?? defaultAdvisor(base).choices);
  const after = roomLooks("kitchen", a.plan, at(base, inputs, cosmeticAll));
  assert.equal(byId(after, "cosmetic")!.inPlan, true, "once used, Cosmetic is the plan's look");
  assert.equal(byId(after, "plan"), undefined, "…and there is no separate \"Your plan\"");
});

test("looks: the figures are the engine's — each line's cost, what it adds, and the deal exactly as \"Use this look\" then works it", () => {
  for (const seed of [3, 11, 21, 42]) {
    const a = analysis({ seed });
    const { base, inputs } = studioOf(a);
    const state = defaultAdvisor(base);
    for (const kind of ["kitchen", "bathroom", "exterior"] as RoomKind[]) {
      for (const look of roomLooks(kind, a.plan, at(base, inputs, state))) {
        const f = look.figures!;
        assert.ok(f, "an editable result's looks carry figures");
        // What "Use this look in my plan" does (components: advisor.applyScope = advisor.ts applyWholeScope).
        const next = look.choices ? applyWholeScope(base, state, look.choices) : state;
        const live = advisorLive(base, inputs, next, 420_000);
        const plan = scopeOf(base, next.choices);
        const cost = scopeCost(plan, next);
        const keys = roomLines(kind);
        const doing = plan.items.filter((i) => keys.includes(i.key) && (i.action === "refresh" || i.action === "replace" || i.action === "required"));
        assert.ok(near(f.cost, sum(doing.map((i) => cost.lines.find((l) => l.key === i.key)!.used))), `${seed} ${kind} ${look.id}: cost`);
        // What the look adds is what its chosen lines add; a line the plan must do anyway (the roof) is cost, not value.
        assert.ok(near(f.valueAdded, sum(doing.filter((i) => i.action !== "required").map((i) => i.valueAdded))), `${seed} ${kind} ${look.id}: value added`);
        assert.deepEqual(f.required, doing.filter((i) => i.action === "required").map((i) => i.label), `${seed} ${kind} ${look.id}: required lines named`);
        assert.ok(near(f.resale, live.resale) && f.resaleBasis === next.resale.basis, `${seed} ${kind} ${look.id}: the resale it rests on`);
        assert.ok(near(f.deal.profit, live.live.deal.profit), `${seed} ${kind} ${look.id}: profit`);
        if (look.choices) {
          assert.ok(near(f.deal.arv, estimateFor(base, look.choices)) || near(f.deal.arv, base.resale), "worked on the scope's own resale");
          assert.ok(near(f.deal.profit, liveNumbers(cost.rehab, live.resale, inputs, 420_000).deal.profit));
          assert.ok(near(f.vsPlan!, f.deal.profit - advisorLive(base, inputs, state, 420_000).live.deal.profit), "set against the deal on screen");
          assert.equal(f.vsPlanIsScreen, true);
          assert.equal(f.onOwnEstimate, null);
          // Used: it is the plan's look, with the same profit to the cent, and nothing to compare it with.
          const used = roomLooks(kind, a.plan, at(base, inputs, next)).find((l) => l.id === look.id)!;
          assert.equal(used.inPlan, true);
          assert.equal(used.choices, null);
          assert.ok(near(used.figures!.deal.profit, f.deal.profit), `${seed} ${kind} ${look.id}: the same profit once used`);
          assert.equal(used.figures!.vsPlan, null);
        } else {
          assert.equal(look.inPlan, true);
          assert.equal(f.vsPlan, null);
        }
        for (const l of f.lines) assert.ok(keys.includes(l.key), "only the room's own lines");
      }
    }
  }
});

test("looks: a typed cost and the crew discount are the look's costs; whole-house lines say so", () => {
  const a = analysis();
  const { base, inputs } = studioOf(a);
  const plain = roomLooks("kitchen", a.plan, at(base, inputs, defaultAdvisor(base)));
  const state = cleanAdvisor(base, { ...defaultAdvisor(base), crewPct: 0.2, costs: [{ key: "kitchen", action: "refresh", cost: 4_321 }] });
  const looks = roomLooks("kitchen", a.plan, at(base, inputs, state));
  const cosmetic = byId(looks, "cosmetic")!.figures!;
  assert.equal(cosmetic.lines.find((l) => l.key === "kitchen")!.cost, 4_321, "the cost typed for a kitchen refresh");
  const flooringPlain = byId(plain, "cosmetic")!.figures!.lines.find((l) => l.key === "flooring")!.cost;
  assert.ok(near(cosmetic.lines.find((l) => l.key === "flooring")!.cost, flooringPlain * 0.8), "the crew discount on a cost not typed");
  assert.equal(cosmetic.lines.find((l) => l.key === "kitchen")!.shared, null);
  assert.equal(cosmetic.lines.find((l) => l.key === "flooring")!.shared, "One line for the whole house");
  assert.equal(cosmetic.lines.find((l) => l.key === "paint")!.shared, "One line for the whole house");
  // The costs never move the resale: the look adds the same with or without them.
  assert.ok(near(cosmetic.valueAdded, byId(plain, "cosmetic")!.figures!.valueAdded));
});

test("looks: a room where nothing the photos show needs work has no Cosmetic and no Full remodel", () => {
  const par: CategoryNeeds = { ...NEEDS, kitchen: "none", flooring: "none", paint: "none" };
  const a = analysis({ needs: par });
  const { base, inputs } = studioOf(a);
  assert.deepEqual(linesNeedingWork("kitchen", a.plan), []);
  assert.deepEqual(roomLooks("kitchen", a.plan, at(base, inputs, defaultAdvisor(base))), []);
  // A part at par the person chose to redo anyway is their plan's look, and still not a Cosmetic or Full.
  const redo = changeScope(base, defaultAdvisor(base), { ...defaultAdvisor(base).choices, paint: "refresh" });
  const looks = roomLooks("kitchen", a.plan, at(base, inputs, redo));
  assert.deepEqual(looks.map((l) => l.id), ["plan"]);
  assert.deepEqual(looks[0].lines, [{ key: "paint", work: "refresh" }]);
});

test("looks: no Full remodel where nothing needs replacing — a refresh brings every line to par, so Cosmetic is the whole of it", () => {
  const light: CategoryNeeds = { ...NEEDS, baths: "refresh", flooring: "refresh", paint: "refresh" };
  const a = analysis({ needs: light });
  const { base, inputs } = studioOf(a);
  const looks = roomLooks("bathroom", a.plan, at(base, inputs, defaultAdvisor(base)));
  assert.deepEqual(looks.map((l) => l.id), ["cosmetic"]);
  assert.equal(looks[0].inPlan, true, "the analysis refreshes what a refresh brings to par, so Cosmetic is the plan");
  // New fixtures where a refresh would do is the person's own choice: it shows as their plan's look, and can be drawn.
  const more = changeScope(base, defaultAdvisor(base), { ...defaultAdvisor(base).choices, baths: "replace" });
  const mine = roomLooks("bathroom", a.plan, at(base, inputs, more));
  assert.deepEqual(mine.map((l) => l.id), ["cosmetic", "plan"]);
  assert.deepEqual(mine[1].lines[0], { key: "baths", work: "replace" });
  // A full remodel is the analysis' own plan wherever the analysis replaces what needs replacing.
  const kitchen = roomLooks("kitchen", a.plan, at(base, inputs, defaultAdvisor(base)));
  assert.deepEqual(byId(kitchen, "full")!.lines, [{ key: "kitchen", work: "replace" }, { key: "flooring", work: "refresh" }, { key: "paint", work: "refresh" }]);
});

test("looks: the outside keeps a roof the plan must redo as required in every look; a part at par redone by choice stays as chosen", () => {
  const a = analysis();
  const { base, inputs } = studioOf(a);
  const looks = roomLooks("exterior", a.plan, at(base, inputs, defaultAdvisor(base)));
  const cosmetic = byId(looks, "cosmetic")!;
  const full = byId(looks, "full")!;
  assert.deepEqual(cosmetic.lines, [{ key: "exterior", work: "refresh" }, { key: "landscaping", work: "refresh" }, { key: "windows", work: "refresh" }, { key: "roof", work: "required" }]);
  assert.deepEqual(full.lines, [{ key: "exterior", work: "replace" }, { key: "landscaping", work: "refresh" }, { key: "windows", work: "replace" }, { key: "roof", work: "required" }]);
  assert.ok(!Object.keys(cosmetic.choices ?? {}).includes("roof"), "a system is never one of the look's choices");
  // Lines of other rooms do not change a room's looks.
  const otherRoom = changeScope(base, defaultAdvisor(base), { ...defaultAdvisor(base).choices, kitchen: "skip" });
  const again = roomLooks("exterior", a.plan, at(base, inputs, otherRoom));
  assert.equal(byId(again, "cosmetic")!.signature, cosmetic.signature);
  assert.equal(byId(again, "full")!.signature, full.signature);
});

test("looks: a look in the choices changes only the room's lines that need work", () => {
  const a = analysis();
  const { base, inputs } = studioOf(a);
  const state = defaultAdvisor(base);
  const cosmetic = byId(roomLooks("kitchen", a.plan, at(base, inputs, state)), "cosmetic")!;
  assert.ok(cosmetic.choices, "the analysis replaces the kitchen, so Cosmetic is not the plan and has choices of its own");
  const changed = (Object.keys(cosmetic.choices!) as CategoryKey[]).filter((k) => cosmetic.choices![k] !== state.choices[k]);
  for (const k of changed) assert.ok(linesNeedingWork("kitchen", a.plan).includes(k), `${k} is one of the kitchen's lines needing work`);
  assert.ok(changed.length > 0);
});

test("looks: profits are set side by side like for like — a plan on a kept or typed resale is also worked on its own estimate", () => {
  for (const seed of [3, 11, 21, 42]) {
    const a = analysis({ seed });
    const { base, inputs } = studioOf(a);
    // A line changed by hand: the resale is kept as it was, so the deal on screen is not on its scope's own estimate.
    const kept = changeScope(base, defaultAdvisor(base), { ...defaultAdvisor(base).choices, kitchen: "refresh" });
    // …or the person typed their own.
    const mine = cleanAdvisor(base, { ...defaultAdvisor(base), resale: { basis: "mine", value: base.resale - 40_000 } });
    for (const state of [kept, mine]) {
      const now = advisorLive(base, inputs, state, 420_000);
      const own = liveNumbers(now.cost.rehab, now.estimate, inputs, 420_000).deal.profit;
      assert.ok(Math.abs(now.resale - now.estimate) > 1, `${seed}: the screen's resale is not the scope's estimate`);
      const looks = roomLooks("kitchen", a.plan, at(base, inputs, state));
      const plan = lookInPlan(looks)!;
      assert.ok(near(plan.figures!.deal.profit, now.live.deal.profit), "the plan's card shows the deal on screen");
      assert.equal(plan.figures!.resaleBasis, state.resale.basis, "…and says what its resale is");
      assert.ok(plan.figures!.onOwnEstimate && near(plan.figures!.onOwnEstimate.profit, own) && near(plan.figures!.onOwnEstimate.resale, now.estimate), "…with the plan on its own estimate beside it");
      for (const look of looks.filter((l) => !l.inPlan)) {
        const f = look.figures!;
        assert.ok(near(f.vsPlan!, f.deal.profit - own), `${seed} ${look.id}: set against the plan on its own estimate, not the screen's`);
        assert.equal(f.vsPlanIsScreen, false);
        assert.equal(f.resaleBasis, near(f.resale, base.resale) ? "analysis" : "estimate");
        assert.equal(f.onOwnEstimate, null);
      }
    }
  }
});

test("looks: a look whose profit rests on costs below the typical range says so (a deep crew discount, a cost typed low)", () => {
  const a = analysis();
  const { base, inputs } = studioOf(a);
  const plain = roomLooks("kitchen", a.plan, at(base, inputs, defaultAdvisor(base)));
  for (const l of plain) assert.deepEqual(l.figures!.belowTypical, [], `${l.id}: standard costs are inside the range`);
  const crew = cleanAdvisor(base, { ...defaultAdvisor(base), crewPct: 0.5 });
  for (const l of roomLooks("kitchen", a.plan, at(base, inputs, crew))) assert.ok(l.figures!.belowTypical.length > 0 && l.figures!.belowTypical.every((b) => !b.typed), `${l.id}: the crew discount`);
  const typed = cleanAdvisor(base, { ...defaultAdvisor(base), costs: [{ key: "kitchen", action: "refresh", cost: 100 }] });
  const cosmetic = byId(roomLooks("kitchen", a.plan, at(base, inputs, typed)), "cosmetic")!;
  assert.deepEqual(cosmetic.figures!.belowTypical.map((b) => `${b.key}:${b.typed}`), ["kitchen:true"]);
});

test("looks: a result with no advisor still offers the looks as pictures, without figures or a way to change the plan", () => {
  const a = analysis();
  const looks = roomLooks("kitchen", a.plan, null);
  assert.ok(byId(looks, "cosmetic") && byId(looks, "full"));
  for (const l of looks) {
    assert.equal(l.figures, null);
    assert.equal(l.choices, null);
  }
  assert.equal(looks.filter((l) => l.inPlan).length, 1);
  assert.deepEqual(roomLooks("kitchen", null, null), []);
});

test("looks: no sold prices — each look's cost from the plan's prices, every profit on the person's own resale value, like for like, and nothing said to be added", () => {
  const subject: PropertyFacts = { id: "no-record:9-nowhere-rd", lat: 0, lng: 0, submarket: "98203", sqft: 1_650, lotSqft: null, beds: 3, baths: 2, yearBuilt: 1954, garage: null, condition: "dated" };
  const needs: CategoryNeeds = { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "none", roof: "replace", electrical: "unknown", plumbing: "unknown", hvac: "unknown", basement: "none" };
  const plan = costOnlyPlan({ subject, needs });
  const b: NoSalesBase = { subject, asOf: ASOF, rehab: rehabFromCondition(subject.condition, subject.sqft, DEFAULT_MARKET_CONFIG), askingPrice: 300_000, terms: { ...DEFAULT_DEAL_TERMS, rehab: plan.rehab.likely }, riskFlags: [], narrative: [] };
  const resale = 620_000;
  const report = ownResaleReport(b, resale);
  const studio = studioBase(report);
  assert.ok(studio.editable);
  if (!studio.editable) return;
  const ab = advisorBase(report, ownPlan(plan, resale), studio);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  const looks = roomLooks("kitchen", null, at(ab.base, studio.inputs, defaultAdvisor(ab.base), 300_000));
  const refreshed = looks.find((l) => l.id === "cosmetic")!;
  const remodeled = looks.find((l) => l.id === "full")!;
  assert.ok(remodeled.inPlan, "the plan replaces the kitchen and the floors");
  for (const l of [refreshed, remodeled]) {
    const f = l.figures!;
    assert.deepEqual([f.own, f.resale, f.valueAdded, f.onOwnEstimate, f.resaleEstimated, f.vsPlanIsScreen], [true, resale, 0, null, false, true], l.id);
    assert.equal(f.cost, f.lines.reduce((sum, x) => sum + x.cost, 0), "the cost is the plan's priced lines, added up");
  }
  assert.ok(refreshed.figures!.cost < remodeled.figures!.cost);
  // On one resale value, the looks differ by what they cost: Refreshed against the plan, like for like.
  assert.equal(Math.round(refreshed.figures!.vsPlan!), Math.round(refreshed.figures!.deal.profit - remodeled.figures!.deal.profit));
  assert.equal(remodeled.figures!.vsPlan, null);
  // No resale value entered yet: Deal Studio cannot be worked, so the looks carry no figures at all (the screen says what is needed).
  assert.deepEqual(studioBase(ownResaleReport(b, null)), { editable: false, why: "no-deal" });
});
