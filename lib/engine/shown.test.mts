/**
 * The deal table's whole dollars (lib/engine/shown.ts): every list adds up to the total it shows, resale - total -
 * a partner's share = profit, the price, the renovation, the resale and the profit are the dollars every other screen
 * shows, and the figures shown only in the table stay within $2 of the exact ones (nearly always $1). The re-check of
 * addbc4d found the lines a dollar or two off their totals when each was rounded alone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TYPICAL_MONEY, clampMoney, termsFromMoney } from "./money";
import { evaluateDeal } from "./deal";
import { evaluate } from "./evaluate";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG } from "./defaults";
import { generateMarketData } from "./synthetic";
import { roundToTotal, shownDeal, shownMoney } from "./shown";
import type { DealInputs } from "./types";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const within = (shown: number, exact: number, what: string) => assert.ok(Math.abs(shown - exact) < 2, `${what}: ${shown} is not within $2 of ${exact}`);

test("largest remainder: the parts add up to the total rounded, each within a dollar, a whole part and a zero left alone", () => {
  assert.deepEqual(roundToTotal([0.4, 0.4, 0.2], 1), [1, 0, 0]);
  assert.deepEqual(roundToTotal([1.5, 1.5, 1], 4), [2, 1, 1]);
  assert.deepEqual(roundToTotal([410_000, 64_960.4, 30_520.7, 2_300, 3_708.33, 45_902.57], 557_392), [410_000, 64_960, 30_521, 2_300, 3_708, 45_903]);
  // The total asks for a dollar more than the parts' sum: it goes to a part with a remainder, never the price or a zero.
  assert.deepEqual(roundToTotal([410_000, 100.2, 0], 410_101), [410_000, 101, 0]);
  // A dollar less: off the smallest remainder, the price last.
  assert.deepEqual(roundToTotal([410_000, 100.2, 50.9], 410_149), [410_000, 99, 50]);
  assert.deepEqual(roundToTotal([], 5), []);
  assert.deepEqual(roundToTotal([Number.NaN, 2.6], 3), [0, 3]);
});

test("the deal table adds up, line by line, on 3,000 random itemised deals and 1,000 rough ones", () => {
  let seed = 99;
  const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a: number, b: number) => a + (b - a) * r();
  for (let i = 0; i < 3_000; i++) {
    const m = clampMoney({
      ...TYPICAL_MONEY,
      pay: (["lender", "cash", "partner", "private"] as const)[Math.floor(r() * 4)],
      partnerShare: r() < 0.5 ? 0 : pick(0.1, 0.9),
      lender: { ...TYPICAL_MONEY.lender, rate: pick(0.06, 0.14), points: pick(0, 0.03), interestOn: r() < 0.5 ? "whole" : "drawn" },
      hold: { ...TYPICAL_MONEY.hold, hoa: pick(0, 300) },
      sell: { ...TYPICAL_MONEY.sell, washington: r() < 0.7, transferTax: pick(0, 0.02), staging: r() < 0.5 ? 0 : pick(0, 5_000), concessions: r() < 0.5 ? 0 : pick(0, 0.03) },
    });
    const t = termsFromMoney(m, { months: Math.round(pick(1, 12)), house: { washington: r() < 0.5, asOf: "2026-11-30", taxAnnual: pick(2_000, 12_000), hoaMonthly: r() < 0.3 ? pick(0, 400) : undefined }, from: "mine" });
    const deal = evaluateDeal(pick(3e5, 1.5e6), { askingPrice: Math.round(pick(2e5, 9e5)), rehab: pick(1e4, 2e5), ...t });
    const L = deal.lines!;
    const s = shownDeal(deal);
    const g = s.money!;
    // The costs add up to the total, and resale - total - share = profit, the resale and the profit as shown everywhere.
    assert.equal(s.purchase + s.rehab + g.lender.total + g.buy.total + g.hold.total + g.sell.total, s.total);
    assert.equal(s.resale - s.total - s.cut, s.profit);
    assert.equal(s.resale, Math.round(deal.arv));
    assert.equal(s.profit, Math.round(deal.profit));
    // The four shown elsewhere (the deal line, the Studio, the cards) are the same dollars here.
    assert.equal(s.purchase, deal.purchasePrice, "a price typed in whole dollars is shown as typed");
    assert.equal(s.rehab, Math.round(deal.rehabWithReserve), "the renovation as the deal line shows it");
    assert.equal(s.before, s.resale - s.total);
    // Each group's lines add up to its total.
    assert.equal(g.lender.interest + g.lender.points + g.lender.flatFees + g.lender.drawFees, g.lender.total);
    assert.equal(g.buy.escrow + g.buy.title + g.buy.other, g.buy.total);
    assert.equal(g.hold.tax + g.hold.insurance + g.hold.utilities + g.hold.hoa, g.hold.total);
    assert.equal(sum([g.sell.commission, g.sell.state, g.sell.local, g.sell.escrow, g.sell.title, g.sell.staging, g.sell.concessions]), g.sell.total);
    // The table's own figures within $2 of the exact ones (they take up the four roundings above); a line that is
    // nothing stays nothing (so a hidden line hides no dollar).
    within(s.total, deal.totalCost, "total");
    within(s.cut, L.partner.share > 0 ? L.partner.cut : 0, "partner");
    within(g.lender.total, L.loan.amount > 0 ? L.lender.total : 0, "lender");
    within(g.hold.total, L.hold.total, "hold");
    within(g.sell.total, L.sell.total, "sell");
    within(g.hold.tax, L.hold.tax * L.hold.months, "tax");
    within(g.sell.state, L.sell.excise.state, "excise");
    for (const [shown, exact] of [[g.sell.staging, L.sell.staging], [g.sell.concessions, L.sell.concessions], [g.hold.hoa, L.hold.hoa], [g.sell.local, L.sell.excise.local], [g.lender.drawFees, L.lender.drawFees]] as const) {
      if (exact === 0) assert.equal(shown, 0);
    }
  }
  for (let i = 0; i < 1_000; i++) {
    const d: DealInputs = { ...DEFAULT_DEAL_TERMS, askingPrice: pick(1e5, 9e5), rehab: pick(0, 3e5), holdingMonths: Math.round(pick(1, 12)), monthlyHolding: pick(0, 3_000), financing: { rate: pick(0, 0.15), ltc: r(), points: pick(0, 0.03) } };
    const deal = evaluateDeal(pick(2e5, 1.5e6), d);
    const s = shownDeal(deal);
    assert.equal(s.money, null);
    assert.equal(s.purchase + s.rehab + s.rough!.holding + s.rough!.financing + s.rough!.closing, s.total);
    assert.equal(s.resale - s.total, s.profit);
    assert.equal(s.cut, 0);
    assert.equal(s.purchase, Math.round(deal.purchasePrice));
    assert.equal(s.rehab, Math.round(deal.rehabWithReserve));
    assert.equal(s.profit, Math.round(deal.profit));
    within(s.rough!.financing, deal.financingCost, "financing");
    within(s.rough!.holding, deal.holdingCost, "holding");
  }
});

test("a group on its own (My numbers' example) adds up to its own total rounded", () => {
  const t = termsFromMoney(TYPICAL_MONEY, { months: 5, house: { washington: true, asOf: "2026-11-30" }, from: "typical" });
  const deal = evaluateDeal(635_000, { askingPrice: 410_000, rehab: 58_000, ...t });
  const g = shownMoney(deal.lines!);
  assert.equal(g.sell.total, Math.round(deal.lines!.sell.total));
  assert.equal(sum([g.sell.commission, g.sell.state, g.sell.local, g.sell.escrow, g.sell.title, g.sell.staging, g.sell.concessions]), g.sell.total);
  assert.equal(g.hold.tax + g.hold.insurance + g.hold.utilities + g.hold.hoa, g.hold.total);
});

test("the narrative's sum of an itemised deal adds up too; a rough deal's sentence is as it always was", () => {
  const { subject, sales } = generateMarketData({ seed: 42, count: 600 });
  const parts = (line: string) => [...line.split(" = ")[0].matchAll(/\$([\d,]+)/g)].map((x) => Number(x[1].replace(/,/g, "")));
  const totalOf = (line: string) => Number(/= \$([\d,]+) all-in/.exec(line)![1].replace(/,/g, ""));
  let seen = 0;
  for (const share of [0, 0.37]) {
    for (const asking of [401_234, 455_678.9, 512_345]) {
      const m = { ...TYPICAL_MONEY, pay: share ? ("partner" as const) : ("lender" as const), partnerShare: share };
      const t = termsFromMoney(m, { months: 5, house: { washington: true, asOf: "2026-09-01", taxAnnual: 5_123.45 }, from: "mine" });
      const report = evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...t, askingPrice: asking } });
      const line = report.narrative.find((l) => l.startsWith("Deal: "))!;
      assert.equal(sum(parts(line)), totalOf(line), line);
      if (report.deal.partnerCut) assert.match(line, /The partner's 37% of what is left, \$[\d,]+, comes off after the costs\./);
      seen++;
    }
  }
  assert.equal(seen, 6);
  // The six rough numbers: the sentence each figure rounded alone, as before this branch.
  const rough = evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 455_678.9 } });
  const d = rough.deal;
  const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
  const want = `Deal: purchase $${fmt(d.purchasePrice)} + rehab $${fmt(d.rehabWithReserve)} + holding $${fmt(d.holdingCost)} + financing $${fmt(d.financingCost)} + closing $${fmt(d.closingBuy + d.closingSell)} = $${fmt(d.totalCost)} all-in`;
  assert.ok(rough.narrative.some((l) => l.startsWith(want)), want);
});

test("more than a dollar from the exact figure is rare: under 0.5% of the table's own figures", () => {
  let seed = 5;
  const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a: number, b: number) => a + (b - a) * r();
  let figures = 0;
  let over = 0;
  for (let i = 0; i < 2_000; i++) {
    const m = clampMoney({ ...TYPICAL_MONEY, pay: (["lender", "cash", "partner"] as const)[Math.floor(r() * 3)], partnerShare: r() < 0.5 ? 0 : pick(0.1, 0.9), hold: { ...TYPICAL_MONEY.hold, hoa: pick(0, 300) } });
    const t = termsFromMoney(m, { months: Math.round(pick(1, 12)), house: { washington: r() < 0.7, asOf: "2026-11-30", taxAnnual: pick(2_000, 12_000) }, from: "mine" });
    const deal = evaluateDeal(pick(3e5, 1.5e6), { askingPrice: pick(2e5, 9e5), rehab: pick(1e4, 2e5), ...t });
    const s = shownDeal(deal);
    const g = s.money!;
    const L = deal.lines!;
    for (const [shown, exact] of [[s.total, deal.totalCost], [g.lender.total, L.loan.amount > 0 ? L.lender.total : 0], [g.buy.total, L.buy.total], [g.hold.total, L.hold.total], [g.sell.total, L.sell.total], [g.sell.commission, L.sell.commission], [g.sell.state, L.sell.excise.state], [g.hold.tax, L.hold.tax * L.hold.months]] as const) {
      figures++;
      if (Math.abs(shown - exact) > 1) over++;
    }
  }
  assert.ok(over / figures < 0.005, `${over} of ${figures}`);
});
