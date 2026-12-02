import { test } from "node:test";
import assert from "node:assert/strict";
import { CALC_BOUNDS, EXAMPLE, EXAMPLE_STATE, GUIDE_HOUSES, SEVENTY_RULE, clampCalc, flipCalc, houseOf, inputFromQuery, limitMoves, moneyOf, ruleComparisons, seventyRuleOffer, startInput, type CalcInput } from "./flip-calc.ts";
import { TYPICAL_INSURANCE, TYPICAL_MONEY, TYPICAL_TAX_SHARE, washingtonExcise, closingDay } from "../engine/money.ts";
import { STATE_CODES, STATE_TABLES, stateCostsFor } from "../engine/states.ts";

// A fixed day: the sale closes that day plus the months, and Washington's excise table is the closing day's.
const DAY = "2026-12-02";
const R = Math.round;

/** A spread of deals: the example, cash, other states, own tax rates, a long hold, a cheap house, a dear one, a loss. */
const DEALS: [string, CalcInput][] = [
  ["the example", startInput()],
  ["all cash", { ...startInput(), loan: false }],
  ["Ohio", { ...startInput(), state: "OH" }],
  ["New York (the buyer pays the title policy)", { ...startInput(), state: "NY" }],
  ["Vermont (the buyer's transfer tax)", { ...startInput(), state: "VT" }],
  ["Nebraska (the title policy split)", { ...startInput(), state: "NE" }],
  ["Texas (no state tax on a sale)", { ...startInput(), state: "TX" }],
  ["Ohio, own rates", { ...startInput(), state: "OH", ownTax: true, transferTax: 0.01, buyTax: 0.005 }],
  ["a year's hold", { ...startInput(), months: 12 }],
  ["a cheap house", { ...startInput(), price: 120_000, rehab: 45_000, resale: 250_000, months: 4 }],
  ["a dear house in New York (the mansion tax)", { ...startInput(), state: "NY", price: 1_200_000, rehab: 150_000, resale: 1_700_000, months: 8 }],
  ["a loss", { ...startInput(), price: 600_000 }],
  ["a loan held to the cap on the resale", { ...startInput(), price: 500_000, purchaseShare: 1, resale: 520_000 }],
];

test("the calculator starts on the example, in the state the typical numbers are from, with the typical numbers", () => {
  const s = startInput();
  assert.deepEqual({ price: s.price, rehab: s.rehab, resale: s.resale, months: s.months }, { ...EXAMPLE });
  assert.equal(s.state, EXAMPLE_STATE);
  assert.equal(EXAMPLE_STATE, TYPICAL_MONEY.sell.state);
  assert.equal(s.target, TYPICAL_MONEY.target.dollars);
  assert.equal(s.loan, true);
  assert.equal(s.ownTax, false);
  assert.equal(s.rate, TYPICAL_MONEY.lender.rate);
  assert.equal(s.points, TYPICAL_MONEY.lender.points);
  assert.equal(s.purchaseShare, TYPICAL_MONEY.lender.purchaseShare);
  assert.equal(s.commission, TYPICAL_MONEY.sell.commission);
  assert.equal(s.reserve, TYPICAL_MONEY.reserve);
  // Untouched, the money is the typical money itself: the calculator starts where a person with no numbers starts.
  assert.deepEqual(moneyOf(s), TYPICAL_MONEY);
  // …in any state: the state is the house's, never a change to the person's numbers.
  assert.deepEqual(moneyOf({ ...s, state: "OH" }), TYPICAL_MONEY);
});

test("the example comes to the figures the home page's sample shows at its market-ready level", () => {
  const r = flipCalc(startInput(), DAY);
  assert.equal(r.shown.profit, 77_608);
  assert.equal(r.offer, 426_587);
  assert.equal(R(r.live.cashNeeded), 84_490);
  assert.equal(R(r.downside), 5_723);
  assert.equal(R(r.downsideLater), 1_245);
  assert.equal(r.standing, "makes");
  assert.equal(R(r.reserve), 6_960);
});

test("the table shown adds up, in every state: the price, the work, the four groups are the total, and the resale less it is the profit", () => {
  for (const [name, input] of DEALS) {
    const r = flipCalc(input, DAY);
    const s = r.shown;
    assert.ok(s.money, `${name}: no itemised lines`);
    const m = s.money!;
    assert.equal(s.purchase + s.rehab + m.lender.total + m.buy.total + m.hold.total + m.sell.total, s.total, name);
    assert.equal(s.resale - s.total, s.profit, name);
    assert.equal(s.profit, R(r.live.deal.profit), name);
    // Each group's lines add up to the group's total as shown.
    assert.equal(m.lender.interest + m.lender.points + m.lender.flatFees + m.lender.drawFees, m.lender.total, name);
    assert.equal(m.buy.escrow + m.buy.title + m.buy.ownerTitle + m.buy.transfer + m.buy.other, m.buy.total, name);
    assert.equal(m.hold.tax + m.hold.insurance + m.hold.utilities + m.hold.hoa, m.hold.total, name);
    assert.equal(m.sell.commission + m.sell.state + m.sell.local + m.sell.escrow + m.sell.title + m.sell.staging + m.sell.concessions, m.sell.total, name);
    // The exact figures behind it are the deal's own.
    assert.ok(Math.abs(r.live.deal.totalCost - (r.input.price + r.live.deal.rehabWithReserve + r.lines.lender.total * (r.lines.loan.amount > 0 ? 1 : 0) + r.lines.buy.total + r.lines.hold.total + r.lines.sell.total)) < 0.01, name);
    for (const n of [r.live.deal.profit, r.live.cashNeeded, r.downside, r.downsideLater, r.offer]) assert.ok(Number.isFinite(n), name);
  }
});

test("what the typical numbers leave at nothing is nothing, and cash has no loan to pay for", () => {
  const r = flipCalc(startInput(), DAY);
  assert.deepEqual([r.lines.sell.staging, r.lines.sell.concessions, r.lines.hold.hoa, r.lines.partner.cut], [0, 0, 0, 0]);
  const cash = flipCalc({ ...startInput(), loan: false }, DAY);
  assert.equal(cash.lines.loan.amount, 0);
  assert.equal(cash.lines.lender.total, 0);
  // Title and recording is counted with or without a loan.
  assert.equal(cash.lines.buy.title, TYPICAL_MONEY.buy.title);
  // Every cost before the sale is then the visitor's own cash.
  assert.ok(Math.abs(cash.live.cashNeeded - (cash.live.deal.totalCost - cash.lines.sell.total)) < 0.01);
});

test("at the offer limit the profit is the target, and a dollar more falls short", () => {
  for (const [name, input] of DEALS) {
    const r = flipCalc(input, DAY);
    if (r.offer <= 0) continue;
    const at = flipCalc({ ...input, price: r.offer }, DAY).live.deal.profit;
    const over = flipCalc({ ...input, price: r.offer + 1 }, DAY).live.deal.profit;
    assert.ok(at >= input.target && at < input.target + 2.5, `${name}: at the limit the profit is ${at}`);
    assert.ok(over < input.target, `${name}: a dollar over still makes ${over}`);
  }
  // Making the target at the limit is not the same as being safe there: the example's downside is a loss at that price.
  const s = startInput();
  const limit = flipCalc({ ...s, price: flipCalc(s, DAY).offer }, DAY);
  assert.equal(limit.standing, "downside");
  assert.ok(limit.downside < 0);
});

test("the house's state decides the tax on the sale, as the app's own tables have it", () => {
  const s = startInput();
  // Washington: the state's graduated excise tax by the closing day's table, plus the typical local rate.
  const wa = flipCalc(s, DAY);
  assert.equal(wa.lines.sell.excise.kind, "wa");
  assert.ok(Math.abs(wa.lines.sell.excise.total - (washingtonExcise(s.resale, closingDay(DAY, s.months)) + TYPICAL_MONEY.sell.localExcise * s.resale)) < 0.01);
  // The house is the one that says its state, in the shape a result keeps.
  assert.deepEqual(houseOf(s, DAY), { washington: true, state: "WA", stateCosts: stateCostsFor("WA", "house"), asOf: DAY });
  assert.deepEqual(houseOf({ ...s, state: "OH" }, DAY), { washington: false, state: "OH", stateCosts: stateCostsFor("OH", "house"), asOf: DAY });

  // Ohio: the state's table, the seller's by custom.
  const oh = flipCalc({ ...s, state: "OH" }, DAY);
  assert.deepEqual([oh.lines.sell.excise.kind, oh.lines.sell.excise.code, oh.lines.sell.excise.custom], ["table", "OH", "seller"]);
  assert.ok(oh.lines.sell.excise.total > 0 && oh.lines.sell.excise.total < 0.01 * s.resale);
  assert.equal(oh.lines.buy.transfer.amount, 0);
  // Texas: the table says no state tax on a sale. Nothing is counted, and that is the table's word, not a gap.
  const tx = flipCalc({ ...s, state: "TX" }, DAY);
  assert.deepEqual([tx.lines.sell.excise.kind, tx.lines.sell.excise.custom, tx.lines.sell.excise.total], ["table", "none", 0]);
  // Vermont: the buyer's by custom. Nothing on the sale; the tax is on the purchase.
  const vt = flipCalc({ ...s, state: "VT" }, DAY);
  assert.equal(vt.lines.sell.excise.total, 0);
  assert.ok(vt.lines.buy.transfer.amount > 0);
  // A visitor's own rates take the table's place, on both sides, outside Washington only.
  const own = flipCalc({ ...s, state: "OH", ownTax: true, transferTax: 0.01, buyTax: 0.005 }, DAY);
  assert.equal(own.lines.sell.excise.kind, "mine");
  assert.ok(Math.abs(own.lines.sell.excise.total - 0.01 * s.resale) < 0.01);
  assert.equal(own.lines.buy.transfer.kind, "mine");
  assert.ok(Math.abs(own.lines.buy.transfer.amount - 0.005 * s.price) < 0.01);
  const waOwn = flipCalc({ ...s, ownTax: true, transferTax: 0.01, buyTax: 0.005 }, DAY);
  assert.equal(waOwn.lines.sell.excise.kind, "wa");
  assert.equal(waOwn.shown.profit, wa.shown.profit);
  assert.deepEqual(moneyOf({ ...s, ownTax: true, transferTax: 0.01, buyTax: 0.005 }), TYPICAL_MONEY);
});

test("the state decides the typical insurance and property tax, and who pays the owner's title policy", () => {
  const s = startInput();
  const wa = flipCalc(s, DAY);
  assert.deepEqual([wa.lines.hold.insurance, wa.lines.hold.insuranceFrom, wa.lines.hold.taxFrom, wa.lines.hold.taxShare], [TYPICAL_INSURANCE, "typical", "typical", TYPICAL_TAX_SHARE]);
  assert.deepEqual([wa.lines.sell.titlePayer, wa.lines.buy.ownerTitle], ["seller", 0]);
  // Florida: its homeowners premiums against Washington's, to the dollar a month; its own effective tax rate.
  const fl = flipCalc({ ...s, state: "FL" }, DAY);
  const ratio = STATE_TABLES.insurance.FL!.annual / STATE_TABLES.insurance.WA!.annual;
  assert.deepEqual([fl.lines.hold.insurance, fl.lines.hold.insuranceFrom], [R(TYPICAL_INSURANCE * ratio), "state"]);
  assert.deepEqual([fl.lines.hold.taxFrom, fl.lines.hold.taxShare], ["state", STATE_TABLES.taxRate.FL!.rate]);
  // New York: the buyer pays the owner's title policy, so it is on the purchase and not on the sale.
  const ny = flipCalc({ ...s, state: "NY" }, DAY);
  assert.equal(ny.lines.sell.titlePayer, "buyer");
  assert.ok(ny.lines.buy.ownerTitle > 0 && ny.lines.sell.title === 0);
  // Nebraska: half each.
  const ne = flipCalc({ ...s, state: "NE" }, DAY);
  assert.equal(ne.lines.sell.titlePayer, "split");
  assert.ok(ne.lines.buy.ownerTitle > 0 && ne.lines.sell.title > 0);
});

test("every one of the fifty-one states works out, to figures that add up", () => {
  assert.equal(STATE_CODES.length, 51);
  for (const state of STATE_CODES) {
    const r = flipCalc({ ...startInput(), state }, DAY);
    const s = r.shown;
    assert.ok(s.money && s.resale - s.total === s.profit && Number.isFinite(r.offer) && Number.isFinite(r.live.cashNeeded), state);
    assert.equal(r.lines.sell.excise.code, state);
    assert.ok(r.lines.sell.excise.kind === (state === "WA" ? "wa" : "table"), `${state}: ${r.lines.sell.excise.kind}`);
    for (const n of [r.lines.sell.excise.total, r.lines.buy.transfer.amount, r.lines.hold.insurance, r.lines.hold.tax, r.lines.buy.ownerTitle, r.lines.sell.title]) assert.ok(Number.isFinite(n) && n >= 0, state);
  }
});

test("a visitor's numbers move what they should", () => {
  const s = startInput();
  const base = flipCalc(s, DAY);
  // More work, a lower resale, a longer hold, a dearer loan, a bigger target: each lowers the offer limit.
  for (const change of [{ rehab: s.rehab + 10_000 }, { resale: s.resale - 10_000 }, { months: s.months + 1 }, { rate: s.rate + 0.01 }, { points: s.points + 0.01 }, { target: s.target + 10_000 }, { commission: s.commission + 0.01 }, { reserve: s.reserve + 0.05 }]) {
    assert.ok(flipCalc({ ...s, ...change }, DAY).offer < base.offer, JSON.stringify(change));
  }
  // The price moves the profit, never the resale value or the offer limit.
  const dearer = flipCalc({ ...s, price: s.price + 10_000 }, DAY);
  assert.ok(dearer.live.deal.profit < base.live.deal.profit);
  assert.equal(dearer.offer, base.offer);
  // Cash has no loan to pay for: more profit, and far more cash to bring.
  const cash = flipCalc({ ...s, loan: false }, DAY);
  assert.ok(cash.live.deal.profit > base.live.deal.profit && cash.live.cashNeeded > base.live.cashNeeded);
});

test("every number is held inside the engine's own bounds, and a state that is not one is the example's", () => {
  const wild = clampCalc({ price: -5, rehab: 1e12, resale: Number.NaN, months: 0.2, target: -1, loan: true, state: "ZZ", ownTax: true, transferTax: 9, buyTax: 9, rate: 9, points: 9, purchaseShare: 9, commission: 9, reserve: 9 });
  assert.deepEqual(wild, { price: 0, rehab: 10_000_000, resale: 0, months: 1, target: 0, loan: true, state: EXAMPLE_STATE, ownTax: true, transferTax: CALC_BOUNDS.transferTax.max, buyTax: CALC_BOUNDS.buyTax.max, rate: 0.4, points: 0.1, purchaseShare: 1, commission: 0.1, reserve: 1 });
  assert.equal(clampCalc({ ...startInput(), months: 5.6 }).months, 6);
  assert.equal(clampCalc({ ...startInput(), months: 400 }).months, 36);
  for (const bad of ["", "oh", "Ohio", "__proto__", "constructor", "PR"]) assert.equal(clampCalc({ ...startInput(), state: bad }).state, EXAMPLE_STATE, bad);
  // Whatever is put in, a result comes out with finite figures.
  const r = flipCalc(wild, DAY);
  for (const n of [r.live.deal.profit, r.live.cashNeeded, r.downside, r.downsideLater, r.offer]) assert.ok(Number.isFinite(n));
});

test("a link can hand the calculator whole dollars, months and a state, and nothing else", () => {
  assert.deepEqual(inputFromQuery({}), startInput());
  const q = inputFromQuery({ price: "380000", renovation: "45000", resale: "560000", months: "4", state: "OH" });
  assert.deepEqual({ price: q.price, rehab: q.rehab, resale: q.resale, months: q.months, state: q.state }, { price: 380_000, rehab: 45_000, resale: 560_000, months: 4, state: "OH" });
  // The rest stays typical: a link cannot set the loan, the target or a tax rate.
  assert.equal(q.target, startInput().target);
  const sly = inputFromQuery({ rate: "0", target: "1", ownTax: "true", transferTax: "0" } as Record<string, string>);
  assert.deepEqual([sly.rate, sly.target, sly.ownTax], [startInput().rate, startInput().target, false]);
  // Not whole numbers, out of bounds, or not text: passed over.
  for (const bad of ["-1", "1e9", "12.5", "$5000", " 5000", "5,000", "", "99999999999", "abc", "0x10"]) assert.equal(inputFromQuery({ renovation: bad }).rehab, startInput().rehab, bad);
  assert.equal(inputFromQuery({ months: "0" }).months, startInput().months);
  assert.equal(inputFromQuery({ months: "37" }).months, startInput().months);
  assert.equal(inputFromQuery({ price: "60000000" }).price, startInput().price);
  // A state by its two capital letters, one of the fifty-one; anything else is the example's.
  for (const bad of ["oh", "Ohio", "ZZ", "O", "OHX", "<b>", "__proto__"]) assert.equal(inputFromQuery({ state: bad }).state, EXAMPLE_STATE, bad);
  // The first of a repeated name is the one read.
  assert.equal(inputFromQuery({ price: ["300000", "1"] }).price, 300_000);
});

test("the guide's three houses: what the text says of each is what the engine says", () => {
  const houses = ruleComparisons(DAY);
  assert.deepEqual(houses.map((h) => h.id), GUIDE_HOUSES.map((h) => h.id));
  const [cheaper, example, dearer] = ["cheaper", "example", "dearer"].map((id) => houses.find((h) => h.id === id)!);
  const target = startInput().target;
  // The rule's own arithmetic, to the dollar (70% of 1,400,000 less 150,000 is 830,000, not a cent under).
  assert.deepEqual([cheaper.rule, example.rule, dearer.rule], [130_000, 386_500, 830_000]);
  // "On the cheaper house the rule says more than the price that leaves the target. Pay it and you make less."
  assert.ok(cheaper.rule > cheaper.limit && cheaper.profitAtRule < target && cheaper.profitAtRule > 0);
  // "On the dearer house it errs the other way": the rule stops short of the limit, and its price makes more than the target.
  assert.ok(dearer.rule < dearer.limit && dearer.profitAtRule > target);
  assert.ok(example.rule < example.limit);
  for (const h of houses) {
    // The rule's 30%, less the costs besides the house and the work, is the profit at the rule's price.
    assert.ok(Math.abs(h.thirty - h.otherCosts - h.profitAtRule) < 0.01, h.id);
    // The limit does not depend on the price the comparison was worked at.
    assert.equal(h.limit, flipCalc({ ...startInput(), resale: h.resale, rehab: h.rehab, months: h.months }, DAY).offer, h.id);
  }
  // The guide's cost table: the example bought at its own limit comes to the resale less the target (a dollar or two over).
  const s = startInput();
  const at = flipCalc({ ...s, price: flipCalc(s, DAY).offer }, DAY).shown;
  assert.ok(at.profit >= target && at.profit <= target + 2, String(at.profit));
  assert.equal(at.resale - at.total, at.profit);
});

test("what moves the example's limit: five changes lower it, cash raises it, and $10,000 of work costs more than $10,000 of limit", () => {
  const moves = limitMoves(DAY);
  assert.deepEqual(moves.map((m) => m.id), ["rehab", "resale", "target", "months", "rate", "cash"]);
  for (const m of moves) assert.ok(m.id === "cash" ? m.moves > 0 : m.moves < 0, `${m.id}: ${m.moves}`);
  // The guide's sentence: more than the $10,000 itself (the reserve, and the loan's cost, ride on it).
  assert.ok(moves.find((m) => m.id === "rehab")!.moves < -10_000);
  // A dollar of resale or of profit wanted moves the limit by less than a dollar (selling costs and the loan take their share).
  assert.ok(moves.find((m) => m.id === "resale")!.moves > -10_000 && moves.find((m) => m.id === "target")!.moves > -10_000);
});

test("the 70% rule, shown beside the itemised limit, is 70% of the resale less the repairs", () => {
  assert.equal(SEVENTY_RULE, 0.7);
  assert.equal(R(seventyRuleOffer(635_000, 58_000)), 386_500);
  // The rule and the itemised limit part ways in both directions (the guide's three houses).
  const example = flipCalc(startInput(), DAY);
  assert.ok(example.offer > seventyRuleOffer(635_000, 58_000));
  const cheap = flipCalc({ ...startInput(), price: 120_000, rehab: 45_000, resale: 250_000, months: 4 }, DAY);
  assert.ok(cheap.offer < seventyRuleOffer(250_000, 45_000));
});
