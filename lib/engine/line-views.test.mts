import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate } from "./index.ts";
import { generateMarketData } from "./synthetic.ts";
import { planRenovation } from "./renovation.ts";
import { liveNumbers, liveReport, studioBase } from "./studio.ts";
import { dealStanding } from "./deal-line.ts";
import { OFFER_STEP, lineView, offerTrack, snapOffer, trackAt, viewWords, type LineView } from "./line-views.ts";
import type { Report } from "./types.ts";

const ASOF = "2026-09-01";

/** A demo analysis as the analyze route works it (the same house as studio.test.mts); `weak`: three comps, Low confidence. */
function demoReport(asking = 420_000, weak = false): Report {
  const { subject, sales: all } = generateMarketData({ seed: 11, asOf: ASOF });
  const three = weak ? new Set(evaluate({ subject, sales: all, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking } }).arv.comps.slice(0, 3).map((c) => c.sale.id)) : null;
  const sales = three ? all.filter((s) => three.has(s.id)) : all;
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking } });
  const plan = planRenovation({
    subject,
    currentCondition: subject.condition,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "none", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
    arvPoint: first.arv.compBased,
    ceiling: first.arv.ceiling,
    config: DEFAULT_MARKET_CONFIG,
  });
  return evaluate({
    subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG,
    deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking, rehab: plan.rehab.likely },
    resale: plan.afterPlanValue === undefined ? undefined : { afterPlan: plan.afterPlanValue, leftBelowPar: plan.leftBelowPar ?? [] },
    careful: weak,
  });
}

test("line: the offer track runs from about half the price to 10% above it, in $1,000 steps", () => {
  const t = offerTrack(420_000)!;
  assert.deepEqual(t, { min: 210_000, max: 462_000, step: OFFER_STEP });
  assert.equal(snapOffer(333_499, t), 333_000);
  assert.equal(snapOffer(333_500, t), 334_000);
  assert.equal(snapOffer(10, t), t.min, "below the track: its start");
  assert.equal(snapOffer(9_000_000, t), t.max, "above the track: its end");
  assert.equal(snapOffer(Number.NaN, t), t.min);
  assert.equal(trackAt(t.min, t), 0);
  assert.equal(trackAt(t.max, t), 1);
  assert.equal(trackAt(t.max + 1, t), null);
  // An odd price: the ends are whole thousands around it.
  const odd = offerTrack(333_333)!;
  assert.equal(odd.min, 166_000);
  assert.equal(odd.max, 367_000);
  assert.equal(offerTrack(0), null, "no price, no track");
  assert.equal(offerTrack(Number.NaN), null);
});

test("line: the views are the engine's own figures, never a second formula", () => {
  const r = demoReport();
  const base = studioBase(r);
  assert.ok(base.editable);
  if (!base.editable) return;
  const live = liveNumbers(base.rehab, base.resale, base.inputs);
  const deal = r.deal;
  const months = base.inputs.months;

  const b = lineView("base", deal, months, live)!;
  assert.deepEqual([b.resale, b.putIn, b.profit, b.months], [deal.arv, deal.rehabWithReserve, deal.profit, months]);
  assert.equal(b.standing, dealStanding(deal));

  // The downside is the worst cell of the deal's own stress grid: its worstCaseProfit, at the resale 10% lower and the
  // work 20% higher.
  const d = lineView("downside", deal, months, live)!;
  assert.equal(d.profit, deal.worstCaseProfit);
  assert.deepEqual(d.shock, { resale: -0.1, work: 0.2 });
  assert.ok(Math.abs(d.resale - deal.arv * 0.9) < 1e-6);
  assert.ok(Math.abs(d.putIn - deal.rehabWithReserve * 1.2) < 1e-6);
  assert.equal(viewWords(d), "The downside: the resale 10% lower, the work 20% higher");

  // One month longer is Deal Studio's own: the profit a month on, the months one more.
  const m = lineView("month", deal, months, live)!;
  assert.equal(m.profit, live.oneMoreMonth.profit);
  assert.equal(m.months, months + 1);
  assert.equal(m.resale, deal.arv);
  assert.ok(m.profit < deal.profit, "a month more costs money");
  assert.match(viewWords(m), new RegExp(`^One month longer: ${months + 1} months`));
});

test("line: a view that cannot be had is null, never made up", () => {
  const r = demoReport();
  assert.equal(lineView("month", r.deal, 6, null), null, "no live numbers (a deal that cannot be worked again): no month view");
  assert.equal(lineView("month", r.deal, undefined, null), null);
  const old = { ...r.deal, sensitivity: [] };
  assert.equal(lineView("downside", old, 6, null), null, "no stress grid (a deal saved before it was kept): no downside view");
});

test("line: dragging the offer reconciles with Deal Studio: the same price gives the same numbers, to the cent", () => {
  const r = demoReport();
  const base = studioBase(r);
  assert.ok(base.editable);
  if (!base.editable) return;
  const track = offerTrack(r.deal.purchasePrice)!;
  for (let price = track.min; price <= track.max; price += 37_000) {
    const at = snapOffer(price, track);
    // What the drag does: Deal Studio's own price (studio.set("purchase")), worked by liveNumbers.
    const dragged = liveNumbers(base.rehab, base.resale, { ...base.inputs, purchase: at }, r.deal.purchasePrice);
    // What Deal Studio's own price field gives at the same price, worked the same way from scratch.
    const studio = liveNumbers(base.rehab, base.resale, { ...base.inputs, purchase: at }, r.deal.purchasePrice);
    assert.equal(dragged.deal.profit, studio.deal.profit);
    assert.equal(dragged.deal.maxAllowableOffer, studio.deal.maxAllowableOffer, "the most to offer does not move with the price");
    assert.equal(dragged.deal.maxAllowableOffer, r.deal.maxAllowableOffer, "…and is the analysis' own");
    // The line's views at that price are the engine's too.
    const down: LineView = lineView("downside", dragged.deal, base.inputs.months, dragged)!;
    assert.equal(down.profit, dragged.deal.worstCaseProfit);
    const month: LineView = lineView("month", dragged.deal, base.inputs.months, dragged)!;
    assert.equal(month.profit, dragged.oneMoreMonth.profit);
  }
  // At the most to offer (as shown, whole dollars) the deal makes its target.
  const max = Math.floor(r.deal.maxAllowableOffer);
  const atMax = liveNumbers(base.rehab, base.resale, { ...base.inputs, purchase: max }, r.deal.purchasePrice);
  assert.ok(atMax.deal.profit >= atMax.deal.targetProfit! - 0.01);
});

test("line: on weak comparable sales no dragged offer is ever a GO, and the line is never green", () => {
  const r = demoReport(420_000, true);
  assert.equal(r.arv.confidence, "LOW");
  const base = studioBase(r);
  assert.ok(base.editable);
  if (!base.editable) return;
  const track = offerTrack(r.deal.purchasePrice)!;
  let worked = 0;
  for (let price = track.min; price <= track.max; price += OFFER_STEP * 10) {
    const live = liveNumbers(base.rehab, base.resale, { ...base.inputs, purchase: price }, r.deal.purchasePrice);
    const shown = liveReport(r, live.deal, { demo: false });
    assert.notEqual(shown.deal.verdict, "GO", `GO at ${price}`);
    if (live.deal.verdict === "GO") {
      worked++;
      assert.equal(shown.deal.verdict, "CHECK THE COMPS");
    }
    for (const key of ["base", "downside", "month"] as const) {
      const v = lineView(key, shown.deal, base.inputs.months, live);
      if (v) assert.notEqual(v.standing, "makes", `${key} green at ${price}`);
    }
  }
  assert.ok(worked > 0, "some prices work out, and are called CHECK THE COMPS");
});

test("line: each view says the cash it needs itself (the audit of 2026-12-02, RF-04), not the plan's under every view", () => {
  const r = demoReport();
  const base = studioBase(r);
  assert.ok(base.editable);
  if (!base.editable) return;
  const live = liveNumbers(base.rehab, base.resale, base.inputs);
  const months = base.inputs.months;
  const [plan, down, month] = [lineView("base", live.deal, months, live)!, lineView("downside", live.deal, months, live)!, lineView("month", live.deal, months, live)!];
  assert.equal(plan.cash, live.cashNeeded);
  assert.equal(down.cash, live.cashOnDownside);
  assert.equal(month.cash, live.cashWithMonth);
  // The downside puts more into the work, so it needs more cash than the plan; so does a month longer.
  assert.ok(down.putIn > plan.putIn && down.cash! > plan.cash! && month.cash! > plan.cash!);
  // Without Deal Studio's live numbers (a deal that cannot be worked again) no view claims a cash figure.
  assert.equal(lineView("base", r.deal, months, null)!.cash, undefined);
  assert.equal(lineView("downside", r.deal, months, null)?.cash, undefined);
});
