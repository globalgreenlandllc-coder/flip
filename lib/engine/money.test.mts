/**
 * The itemised money of a deal (lib/engine/money.ts): each line against a slow calculation written out by hand here,
 * the tax table band by band, each cap of the loan binding in turn, and the offer found by halving against the
 * profit it must make.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TYPICAL_MONEY, clampMoney, closingDay, dayOf, drawnInterest, exciseTableFor, isWashingtonZip, moneyCosts, monthsRuleFor, washingtonOf, withPay, monthsFor, sameMoney, scopeWeight, solveOffer, targetFor, termsFromMoney, typicalEscrowHalf, washingtonExcise, type MoneyTerms } from "./money";
import { costsAt, evaluateDeal, fmt, inTodaysWords, maxAllowableOffer, noPriceNarrative, wholeOffer } from "./deal";
import { DEFAULT_DEAL_TERMS } from "./defaults";
import { dealInputs, liveNumbers, monthsRuleWords, studioBase, withMoney, type StudioInputs } from "./studio";
import type { DealInputs, Report } from "./types";

const near = (a: number, b: number, eps = 0.005) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const T = TYPICAL_MONEY;
const money = (over: (m: MoneyTerms) => void): MoneyTerms => {
  const m = structuredClone(T);
  over(m);
  return m;
};

test("Washington's excise tax, band by band, at each edge", () => {
  assert.equal(washingtonExcise(0), 0);
  near(washingtonExcise(100_000), 1_100);
  near(washingtonExcise(525_000), 5_775);
  near(washingtonExcise(525_001), 5_775 + 0.0128);
  near(washingtonExcise(900_000), 5_775 + 375_000 * 0.0128);
  near(washingtonExcise(1_525_000), 5_775 + 12_800);
  near(washingtonExcise(2_000_000), 5_775 + 12_800 + 475_000 * 0.0275);
  near(washingtonExcise(3_025_000), 5_775 + 12_800 + 41_250);
  near(washingtonExcise(4_000_000), 5_775 + 12_800 + 41_250 + 975_000 * 0.03);
});

test("the bands move on January 1, 2027, and the closing day decides which table applies", () => {
  assert.equal(exciseTableFor("2026-12-31").from, "2023-01-01");
  assert.equal(exciseTableFor("2027-01-01").from, "2027-01-01");
  assert.equal(exciseTableFor(undefined).from, "2023-01-01");
  // $540,000: under the old table $15,000 of it is in the second band; under the new one all of it is in the first.
  near(washingtonExcise(540_000, "2026-12-31"), 5_775 + 15_000 * 0.0128);
  near(washingtonExcise(540_000, "2027-01-01"), 540_000 * 0.011);
  near(washingtonExcise(551_000, "2027-03-01"), 6_061);
  near(washingtonExcise(1_551_000, "2027-03-01"), 6_061 + 12_800);
  // A deal analysed in November 2026 and held five months closes in April 2027: the new table.
  assert.equal(closingDay("2026-11-30", 5), "2027-04-30");
  // A day that cannot be read gives no closing day (never an "Invalid Date", and never the clock's day).
  assert.equal(closingDay("tomorrow", 2), undefined);
  assert.equal(closingDay("2026-13-45", 0), undefined);
  assert.equal(closingDay("2026-02-30", 1), undefined);
  assert.equal(dayOf(undefined), undefined);
  assert.equal(dayOf("2026-02-30"), undefined);
  assert.equal(dayOf("2026-02-28T10:00:00Z"), "2026-02-28");
  // Worked out with it: the table without a month, the same on any day.
  const unread = moneyCosts(400_000, 540_000, 50_000, 5, T, { washington: true, asOf: "garbage" });
  assert.equal(unread.sell.excise.closing, null);
  near(unread.sell.excise.state, moneyCosts(400_000, 540_000, 50_000, 5, T, { washington: true }).sell.excise.state);
  const lines = moneyCosts(400_000, 540_000, 50_000, 5, T, { washington: true, asOf: "2026-11-30" });
  near(lines.sell.excise.state, 540_000 * 0.011);
  assert.equal(lines.sell.excise.closing, "2027-04-30");
  const sooner = moneyCosts(400_000, 540_000, 50_000, 1, T, { washington: true, asOf: "2026-11-30" });
  near(sooner.sell.excise.state, 5_775 + 15_000 * 0.0128);
});

test("outside Washington the excise table is not used: one transfer tax, the person's own", () => {
  const m = money((x) => (x.sell.transferTax = 0.01));
  const out = moneyCosts(300_000, 500_000, 40_000, 5, m, { washington: false });
  near(out.sell.excise.state, 5_000);
  assert.equal(out.sell.excise.local, 0);
  assert.equal(out.sell.excise.washington, false);
  // Not known for the house: the person's own setting decides.
  assert.equal(moneyCosts(300_000, 500_000, 40_000, 5, m, {}).sell.excise.washington, true);
  assert.equal(moneyCosts(300_000, 500_000, 40_000, 5, money((x) => (x.sell.washington = false)), {}).sell.excise.washington, false);
});

test("a zip code says whether the house is in Washington, the last five digits of an address", () => {
  assert.equal(isWashingtonZip("98203"), true);
  assert.equal(isWashingtonZip("4803 College Ave, Everett, WA 98203"), true);
  assert.equal(isWashingtonZip("12345 Main St, Tacoma, WA 98402-1234"), true);
  assert.equal(isWashingtonZip("98001 Peachtree Rd, Atlanta, GA 30305"), false);
  assert.equal(isWashingtonZip("97201"), false);
  // An address that names its state is believed over the zip code's range.
  assert.equal(isWashingtonZip("1 Sample St, Fixture Falls, WA 98000"), true);
  assert.equal(isWashingtonZip("1 Main St, Portland, OR 98203"), false);
  assert.equal(isWashingtonZip("1 Main St, Spokane, wa 99201"), true);
  assert.equal(isWashingtonZip("zip not on record"), undefined);
  assert.equal(isWashingtonZip(null), undefined);
  // The review of 2026-11-30: an address with no zip code is read by its state, and a house number is not a zip code.
  assert.equal(isWashingtonZip("12345 NE 85th St, Kirkland, WA"), true);
  assert.equal(isWashingtonZip("16404 SE 260th St, Covington WA"), true);
  assert.equal(isWashingtonZip("12345 NE 85th St, Kirkland, Washington"), true);
  assert.equal(isWashingtonZip("12345 NE 85th St, Kirkland, Washington 98033"), true);
  assert.equal(isWashingtonZip("98101 Main St, Portland, OR"), false);
  assert.equal(isWashingtonZip("12345 Main St, Portland, Oregon"), false);
  assert.equal(isWashingtonZip("1600 Pennsylvania Ave NW, Washington, DC 20500"), false);
  assert.equal(isWashingtonZip("98765 Some Rd, Somewhere"), undefined, "a five-digit house number with no state and no zip code says nothing");
  assert.equal(isWashingtonZip("12345 Washington St"), undefined, "a street named Washington is not the state");
  assert.equal(isWashingtonZip("Washington"), undefined);
  // The re-check of 2026-11-30: a street line that ends in a street's word which is also a state's code says nothing,
  // so the record or the zip code decides. Two letters are a state only after a comma or before a zip code.
  assert.equal(isWashingtonZip("8512 20th Ave NE"), undefined, "NE is the street's, not Nebraska");
  assert.equal(isWashingtonZip("123 Maple Ct"), undefined, "Ct is a court, not Connecticut");
  assert.equal(isWashingtonZip("100 Pine Wy"), undefined, "Wy is a way, not Wyoming");
  assert.equal(isWashingtonZip("45 Elm La"), undefined, "La is a lane, not Louisiana");
  assert.equal(isWashingtonZip("8512 20th Ave NE, Seattle"), undefined);
  assert.equal(isWashingtonZip("8512 20th Ave NE 98115"), true, "the zip code decides");
  assert.equal(isWashingtonZip("Apt 4, 8512 20th Ave NE"), undefined, "a street line after a comma is still a street line");
  assert.equal(isWashingtonZip("12345 NE 85th St Kirkland WA"), undefined, "no comma and no zip code: the record or the zip code decides");
  assert.equal(isWashingtonZip("45 Elm La, Seattle, WA"), true);
  assert.equal(isWashingtonZip("123 Maple Ct, Hartford, CT 06103"), false);
  assert.equal(isWashingtonZip("1234 Ocean Dr, Miami, FL"), false);
  assert.equal(isWashingtonZip("12345 SE 312th St, Auburn, WA 98092, USA"), true);
  assert.equal(isWashingtonZip("12345 SE 312th St, Auburn, WA 98092, United States"), true);
  assert.equal(isWashingtonZip("1 Main St, Seattle, wa 98101"), true);
  assert.equal(isWashingtonZip("1 Main St, Seattle, Wa."), true);
  assert.equal(isWashingtonZip("100 Main St, Washington, DC 20001"), false);
  assert.equal(isWashingtonZip("10 Main St, Washington, PA 15301"), false);
  assert.equal(isWashingtonZip("500 Pine St, Seattle, Washington 98101"), true);
  assert.equal(isWashingtonZip("Seattle, WA, 98101"), true);
  assert.equal(isWashingtonZip("Spokane WA 99201-1234"), true);
  assert.equal(isWashingtonZip("WA 98101"), true);
  assert.equal(isWashingtonZip("1234 Main St, Portland, OR 97201"), false);
  assert.equal(isWashingtonZip(""), undefined);
  assert.equal(washingtonOf("8512 20th Ave NE", "8512 20th Ave NE, Seattle, WA 98115", "98115"), true, "the record says, not the street's NE");
  assert.equal(washingtonOf("8512 20th Ave NE", undefined, "98115"), true, "the zip code says");
  assert.equal(washingtonOf("123 Maple Ct", undefined, "zip not on record"), undefined, "nothing says: the person's own setting");
  // And the excise follows: a Washington house on a street ending NE keeps its excise tax.
  assert.equal(moneyCosts(400_000, 600_000, 50_000, 5, money((x) => (x.sell.washington = false)), { washington: washingtonOf("8512 20th Ave NE", undefined, "98115") }).sell.excise.washington, true);
  // From the first place that says: the address, the record's, the zip code; none, and nothing is guessed.
  assert.equal(washingtonOf("12345 NE 85th St, Kirkland", "12345 NE 85th St, Kirkland, WA 98033", "98033"), true);
  assert.equal(washingtonOf("98765 Some Rd, Somewhere", undefined, "97201"), false);
  assert.equal(washingtonOf("98765 Some Rd, Somewhere", null, "zip not on record"), undefined);
  // And an uncertain house leaves the person's own setting in force.
  assert.equal(moneyCosts(400_000, 600_000, 50_000, 5, T, { washington: washingtonOf("98765 Some Rd, Somewhere") }).sell.excise.washington, true);
  assert.equal(moneyCosts(400_000, 600_000, 50_000, 5, money((x) => (x.sell.washington = false)), { washington: washingtonOf("98765 Some Rd, Somewhere") }).sell.excise.washington, false);
});

test("the loan is the lower of its two limits, and the lines say which one decided", () => {
  // By cost: 90% of 400,000 + 100% of 50,000 = 410,000; by resale: 75% of 700,000 = 525,000.
  const byCost = moneyCosts(400_000, 700_000, 50_000, 6, T, {});
  near(byCost.loan.amount, 410_000);
  assert.equal(byCost.loan.binding, "cost");
  near(byCost.loan.rehabPart, 50_000);
  near(byCost.loan.purchasePart, 360_000);
  near(byCost.loan.downPayment, 40_000);
  // The resale cap binds: 75% of 500,000 = 375,000, the work's part lent in full, the rest of it on the house.
  const byResale = moneyCosts(400_000, 500_000, 50_000, 6, T, {});
  near(byResale.loan.amount, 375_000);
  assert.equal(byResale.loan.binding, "resale");
  near(byResale.loan.rehabPart, 50_000);
  near(byResale.loan.purchasePart, 325_000);
  near(byResale.loan.downPayment, 75_000);
  // Each share on its own.
  near(moneyCosts(400_000, 9e9, 50_000, 6, money((x) => (x.lender.purchaseShare = 0.8)), {}).loan.amount, 370_000);
  near(moneyCosts(400_000, 9e9, 50_000, 6, money((x) => (x.lender.rehabShare = 0.5)), {}).loan.amount, 385_000);
});

test("all cash and a partner's cash carry no loan; a partner's share comes off the profit after every cost", () => {
  const cash = moneyCosts(400_000, 600_000, 50_000, 6, money((x) => (x.pay = "cash")), {});
  assert.equal(cash.loan.amount, 0);
  assert.equal(cash.loan.binding, "none");
  assert.equal(cash.lender.total, 0);
  near(cash.loan.downPayment, 400_000);
  near(cash.cashNeeded, 400_000 + 50_000 + cash.buy.total + cash.hold.total);

  const partner = moneyCosts(400_000, 600_000, 50_000, 6, money((x) => ((x.pay = "partner"), (x.partnerShare = 0.4))), {});
  assert.equal(partner.loan.amount, 0);
  near(partner.partner.before, cash.profit);
  near(partner.partner.cut, cash.profit * 0.4);
  near(partner.profit, cash.profit * 0.6);
  // A loss is not shared.
  const loss = moneyCosts(600_000, 600_000, 50_000, 6, money((x) => ((x.pay = "partner"), (x.partnerShare = 0.4))), {});
  assert.ok(loss.partner.before < 0);
  assert.equal(loss.partner.cut, 0);
  near(loss.profit, loss.partner.before);
  // A partner beside a lender: the loan stays, the share comes off what is left.
  const both = moneyCosts(400_000, 700_000, 50_000, 6, money((x) => (x.partnerShare = 0.5)), {});
  near(both.loan.amount, 410_000);
  near(both.profit, both.partner.before / 2);
});

test("interest on the whole loan from day one, or only on money drawn", () => {
  const whole = moneyCosts(400_000, 700_000, 60_000, 6, T, {});
  near(whole.lender.interest, (420_000 * 0.105 * 6) / 12);
  near(whole.lender.points, 420_000 * 0.02);
  assert.equal(whole.lender.flatFees, 2_500);
  assert.equal(whole.lender.drawFees, 800);

  const drawn = moneyCosts(400_000, 700_000, 60_000, 6, money((x) => (x.lender.interestOn = "drawn")), {});
  // The house's 360,000 for six months; the work's 60,000 drawn evenly over four months of work (half out on average), then all of it for two months on the market.
  near(drawn.lender.interest, (360_000 * 0.105 * 6) / 12 + (60_000 * 0.105 * (4 / 2 + 2)) / 12);
  assert.ok(drawn.lender.interest < whole.lender.interest);
  // A hold shorter than the months on the market still has a month of work.
  near(drawnInterest(100_000, 12_000, 0.12, 1, 2), 100_000 * 0.01 + 12_000 * 0.01 * 0.5);
  // No work lent for: no draw fees.
  assert.equal(moneyCosts(400_000, 700_000, 0, 6, T, {}).lender.drawFees, 0);
});

test("buying, selling and holding, each line as the person's numbers say", () => {
  const out = moneyCosts(600_000, 900_000, 80_000, 5, T, { washington: true, asOf: "2026-01-15", taxAnnual: 6_589, taxYear: 2025, hoaMonthly: 40 });
  // Buying.
  near(out.buy.escrow, 1_200 + 100_000 * 0.00075);
  assert.equal(out.buy.escrowTypical, true);
  assert.equal(out.buy.title, 600);
  assert.equal(out.buy.other, 500);
  // Selling.
  near(out.sell.commission, 45_000);
  near(out.sell.excise.state, 5_775 + 375_000 * 0.0128);
  near(out.sell.excise.local, 4_500);
  near(out.sell.escrow, 1_200 + 400_000 * 0.00075);
  near(out.sell.title, 3_600);
  near(out.sell.total, 45_000 + 5_775 + 4_800 + 4_500 + 1_500 + 3_600);
  // Holding: a twelfth of the record's tax, the listing's HOA dues.
  near(out.hold.tax, 6_589 / 12);
  assert.equal(out.hold.taxFrom, "record");
  assert.equal(out.hold.hoa, 40);
  assert.equal(out.hold.hoaFrom, "listing");
  near(out.hold.total, (6_589 / 12 + 150 + 250 + 40) * 5);
  // Everything adds up to the profit.
  near(out.profit, 900_000 - (600_000 + 80_000 + out.buy.total + out.lender.total + out.hold.total + out.sell.total));
  near(out.cashNeeded, 600_000 + 80_000 + out.buy.total + out.lender.total + out.hold.total - out.loan.amount);

  // Without a record: the typical share of the price. With the person's own number: theirs.
  const typical = moneyCosts(600_000, 900_000, 80_000, 5, T, {});
  near(typical.hold.tax, (600_000 * 0.01) / 12);
  assert.equal(typical.hold.taxFrom, "typical");
  assert.equal(typical.hold.hoaFrom, "mine");
  const mine = moneyCosts(600_000, 900_000, 80_000, 5, money((x) => ((x.hold.tax = 300), (x.buy.escrow = 950), (x.sell.escrow = 1_000), (x.sell.titleDiscount = 0.5), (x.sell.staging = 2_000), (x.sell.concessions = 0.01))), { taxAnnual: 6_589 });
  assert.equal(mine.hold.tax, 300);
  assert.equal(mine.hold.taxFrom, "mine");
  assert.equal(mine.buy.escrow, 950);
  assert.equal(mine.buy.escrowTypical, false);
  assert.equal(mine.sell.escrow, 1_000);
  near(mine.sell.title, 1_800);
  near(mine.sell.concessions, 9_000);
  assert.equal(mine.sell.staging, 2_000);
  assert.equal(moneyCosts(1, 1, 0, 1, T, { taxAnnual: 500, taxSource: "listing" }).hold.taxFrom, "listing");
});

test("the typical escrow fee rises with the price and never jumps, from a price of nothing", () => {
  assert.equal(typicalEscrowHalf(0), 1_200);
  assert.equal(typicalEscrowHalf(Number.NaN), 1_200);
  assert.equal(typicalEscrowHalf(200_000), 1_200);
  assert.equal(typicalEscrowHalf(500_000), 1_200);
  near(typicalEscrowHalf(900_000), 1_500);
  for (let p = 400_000; p < 700_000; p += 997) assert.ok(typicalEscrowHalf(p + 997) - typicalEscrowHalf(p) < 1);
});

test("a sale for less, or work that runs over, does not change the loan it was sized on", () => {
  const base = moneyCosts(400_000, 520_000, 50_000, 6, T, {});
  assert.equal(base.loan.binding, "resale");
  const worse = moneyCosts(400_000, 520_000 * 0.9, 50_000 * 1.2, 6, T, {}, { sizedOn: { resale: 520_000, rehab: 50_000 } });
  near(worse.loan.amount, base.loan.amount);
  near(worse.lender.total, base.lender.total);
  // The extra work is the person's own cash.
  near(worse.cashNeeded - base.cashNeeded, 10_000);
});

/** The profit written out the long way, sharing nothing with moneyCosts but the tax table and the typical escrow fee. */
function slowProfit(p: number, resale: number, rehab: number, months: number, m: MoneyTerms, wa: boolean, reserve = 0): number {
  // The renovation `rehab` carries its reserve; the lender funds only the budget without it.
  const budget = rehab / (1 + reserve);
  let loan = 0;
  if (m.pay === "lender" || m.pay === "private") {
    const a = m.lender.purchaseShare * p + m.lender.rehabShare * budget;
    const b = m.lender.resaleCap * resale;
    loan = Math.max(0, a < b ? a : b);
  }
  const workLoan = Math.min(m.lender.rehabShare * budget, loan);
  const houseLoan = loan - workLoan;
  let interest = 0;
  if (loan > 0) {
    if (m.lender.interestOn === "whole") {
      for (let i = 0; i < months; i++) interest += (loan * m.lender.rate) / 12;
    } else {
      const work = Math.min(months, Math.max(1, months - m.months.sell));
      // Month by month: the work's money is out by a share that grows evenly, measured at the middle of each month.
      for (let i = 0; i < months; i++) {
        const out = i < work ? (i + 0.5) / work : 1;
        interest += ((houseLoan + workLoan * out) * m.lender.rate) / 12;
      }
    }
  }
  const lender = interest + loan * m.lender.points + (loan > 0 ? m.lender.flatFees : 0) + (workLoan > 0 ? m.lender.drawFee * m.lender.draws : 0);
  const buy = (m.buy.escrow ?? typicalEscrowHalf(p)) + m.buy.title + m.buy.other;
  const tax = wa ? washingtonExcise(resale) + m.sell.localExcise * resale : (m.sell.transferTax ?? 0) * resale;
  const sell = m.sell.commission * resale + tax + (m.sell.escrow ?? typicalEscrowHalf(resale)) + m.sell.titlePct * resale * (1 - m.sell.titleDiscount) + m.sell.staging + m.sell.concessions * resale;
  const holdMonthly = (m.hold.tax ?? ((m.hold.taxShare ?? 0.01) * p) / 12) + (m.hold.insurance ?? 150) + m.hold.utilities + m.hold.hoa;
  const before = resale - p - rehab - buy - lender - holdMonthly * months - sell;
  return before > 0 ? before * (1 - m.partnerShare) : before;
}

/** A small seeded generator, so a failure can be run again. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

function randomMoney(r: () => number): MoneyTerms {
  const pick = <X,>(xs: X[]) => xs[Math.floor(r() * xs.length)];
  return clampMoney({
    v: 1,
    pay: pick(["cash", "lender", "private", "partner"]),
    lender: { purchaseShare: 0.5 + r() * 0.5, rehabShare: r(), resaleCap: 0.5 + r() * 0.4, rate: r() * 0.18, points: r() * 0.04, flatFees: r() * 6_000, drawFee: r() * 400, draws: Math.floor(r() * 8), interestOn: pick(["whole", "drawn"]) },
    partnerShare: r() < 0.5 ? 0 : r() * 0.6,
    buy: { escrow: r() < 0.5 ? null : r() * 3_000, title: r() * 2_000, other: r() * 3_000 },
    sell: { commission: r() * 0.07, washington: true, localExcise: r() * 0.01, transferTax: r() * 0.03, escrow: r() < 0.5 ? null : r() * 3_000, titlePct: r() * 0.01, titleDiscount: r() * 0.5, staging: r() * 5_000, concessions: r() * 0.03 },
    hold: { tax: r() < 0.5 ? null : r() * 900, taxShare: r() * 0.02, insurance: r() * 400, utilities: r() * 500, hoa: r() * 300 },
    months: { cosmetic: 3, ready: 5, heavy: 7, sell: Math.floor(r() * 3) },
    target: { dollars: r() * 120_000, share: r() < 0.5 ? 0 : r() * 0.15 },
    crew: 0,
    reserve: r() * 0.2,
  });
}

test("every line adds up to the same profit as a slow calculation, over 20,000 random deals", () => {
  const r = rng(20261130);
  for (let i = 0; i < 20_000; i++) {
    const m = randomMoney(r);
    const resale = 150_000 + r() * 1_800_000;
    const p = resale * (0.3 + r() * 0.8);
    const rehab = r() * 200_000;
    const months = 1 + Math.floor(r() * 14);
    const wa = r() < 0.7;
    const reserve = r() < 0.3 ? 0 : r() * 0.25;
    const got = moneyCosts(p, resale, rehab, months, m, { washington: wa }, { reserve }).profit;
    const want = slowProfit(p, resale, rehab, months, m, wa, reserve);
    assert.ok(Math.abs(got - want) < 0.01, `deal ${i}: ${got} against ${want}`);
  }
});

test("the profit only falls as the price rises, and the offer found makes exactly the target", () => {
  const r = rng(7);
  let solved = 0;
  for (let i = 0; i < 3_000; i++) {
    const m = randomMoney(r);
    const resale = 150_000 + r() * 1_800_000;
    const rehab = r() * 150_000;
    const months = 1 + Math.floor(r() * 12);
    const house = { washington: r() < 0.7, asOf: "2026-11-30" };
    const profitAt = (p: number) => moneyCosts(p, resale, rehab, months, m, house).profit;
    // Monotone: a dearer house never leaves more.
    let last = Infinity;
    for (let k = 0; k <= 20; k++) {
      const now = profitAt((resale * 1.2 * k) / 20);
      assert.ok(now <= last + 1e-6, `deal ${i}: profit rose with the price`);
      last = now;
    }
    const target = targetFor(m.target.dollars, m, resale);
    const offer = solveOffer(resale, rehab, months, m, house, target);
    if (offer < 0) {
      // No price works: even for nothing the house misses the target, by what the answer says.
      near(offer, profitAt(0) - target, 0.01);
      continue;
    }
    solved++;
    // Exactly the target, except at a price of nothing: there the lender's flat fees begin with the first dollar lent,
    // and the most to pay is the last price before them.
    assert.ok(profitAt(offer) >= target - 0.01);
    if (offer > 1) near(profitAt(offer), target, 0.01);
    assert.ok(profitAt(offer + 0.02) < target);
    // The offer as it is shown (whole dollars, rounded down) makes the target.
    assert.ok(profitAt(wholeOffer(offer)) >= target - 1e-6);
  }
  assert.ok(solved > 1_500, `only ${solved} of 3,000 had an offer`);
});

const itemised = (over: Partial<DealInputs> = {}): DealInputs => ({ askingPrice: 420_000, rehab: 60_000, ...termsFromMoney(T, { months: 5, house: { washington: true, asOf: "2026-11-30" }, from: "typical" }), ...over });

test("a deal with itemised terms: its totals are its lines, and the offer is the one that makes the target", () => {
  const d = itemised();
  const deal = evaluateDeal(650_000, d);
  assert.ok(deal.lines);
  const L = deal.lines!;
  near(deal.rehabWithReserve, 60_000 * 1.12);
  near(deal.financingCost, L.lender.total);
  near(deal.closingBuy, L.buy.total);
  near(deal.closingSell, L.sell.total);
  near(deal.holdingCost, L.hold.total);
  near(deal.profit, 650_000 - deal.totalCost);
  near(deal.profit, L.profit);
  assert.equal(deal.targetProfit, 60_000);
  near(costsAt(deal.maxAllowableOffer, 650_000, deal.rehabWithReserve, d).profit, 60_000, 0.01);
  near(maxAllowableOffer(650_000, deal.rehabWithReserve, d), deal.maxAllowableOffer, 1e-6);
  // The terms it was worked out with are kept, the itemised ones among them.
  assert.deepEqual(deal.terms?.money, T);
  assert.equal(deal.terms?.moneyFrom, "typical");
  assert.deepEqual(deal.terms?.house, { washington: true, asOf: "2026-11-30" });
  // Cash on cash rests on the cash the lines say.
  near(deal.roi, deal.profit / L.cashNeeded, 1e-9);
});

test("a target as a share of the resale: the deal must clear the greater of the two", () => {
  const m = money((x) => (x.target.share = 0.12));
  const d = itemised({ ...termsFromMoney(m, { months: 5, from: "mine" }) });
  const deal = evaluateDeal(650_000, d);
  assert.equal(deal.targetProfit, 78_000);
  near(costsAt(deal.maxAllowableOffer, 650_000, deal.rehabWithReserve, d).profit, 78_000, 0.01);
  // On a cheaper house the dollars are the greater.
  assert.equal(evaluateDeal(300_000, d).targetProfit, 60_000);
  assert.equal(targetFor(60_000, undefined, 650_000), 60_000);
});

test("the downside holds the loan at what it was sized on", () => {
  const d = itemised();
  const deal = evaluateDeal(650_000, d);
  const worst = deal.sensitivity.find((s) => s.arvDeltaPct === -0.1 && s.rehabDeltaPct === 0.2)!;
  const by = moneyCosts(420_000, 650_000 * 0.9, deal.rehabWithReserve * 1.2, 5, T, d.house, { reserve: d.hiddenRiskReserve, sizedOn: { resale: 650_000, rehab: deal.rehabWithReserve } });
  near(worst.profit, by.profit);
  near(deal.worstCaseProfit, by.profit);
});

test("a deal worked out with the six rough numbers is untouched: no lines, the old formula, the same to the cent", () => {
  const d: DealInputs = { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, rehab: 50_000 };
  const deal = evaluateDeal(600_000, d);
  assert.equal(deal.lines, undefined);
  assert.equal(deal.terms?.money, undefined);
  const rehab = 50_000 * 1.12;
  const f = (0.11 * 6) / 12 + 0.02;
  near(deal.financingCost, f * 0.85 * (400_000 + rehab));
  near(deal.closingBuy, 6_000);
  near(deal.closingSell, 42_000);
  near(deal.holdingCost, 8_400);
  near(deal.maxAllowableOffer, (600_000 * 0.93 - rehab * (1 + f * 0.85) - 8_400 - 60_000) / (1 + 0.015 + f * 0.85));
});

const reportOf = (deal: ReturnType<typeof evaluateDeal>): Report => ({ subject: { id: "x", lat: 0, lng: 0, submarket: "98203", sqft: 1_800, lotSqft: null, beds: 3, baths: 2, yearBuilt: 1960, garage: null, condition: "dated" }, asOf: "2026-11-30", deal, riskFlags: [], narrative: [] }) as unknown as Report;

test("Deal Studio opens an itemised deal on its own numbers, and works it again to the cent", () => {
  const deal = evaluateDeal(650_000, itemised());
  const base = studioBase(reportOf(deal));
  assert.ok(base.editable);
  if (!base.editable) return;
  assert.ok(sameMoney(base.inputs.money, T));
  const live = liveNumbers(base.rehab, base.resale, base.inputs, deal.purchasePrice);
  near(live.deal.profit, deal.profit);
  near(live.deal.maxAllowableOffer, deal.maxAllowableOffer, 1e-6);
  near(live.cashNeeded, deal.lines!.cashNeeded);
  // One more month costs its interest and its holding.
  const m = live.oneMoreMonth.cost;
  near(m, (deal.lines!.loan.amount * 0.105) / 12 + deal.lines!.hold.monthly, 0.01);
  // A change to one of the person's numbers moves the deal; the same numbers do not.
  const dearer: StudioInputs = { ...base.inputs, money: money((x) => (x.lender.rate = 0.13)) };
  assert.ok(liveNumbers(base.rehab, base.resale, dearer).deal.profit < deal.profit);
  assert.deepEqual(dealInputs(base.rehab, base.inputs).money, base.inputs.money);
});

test("a deal worked out with the rough numbers can be taken over to a person's own", () => {
  const rough = evaluateDeal(600_000, { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, rehab: 50_000 });
  const base = studioBase(reportOf(rough));
  assert.ok(base.editable);
  if (!base.editable) return;
  assert.equal(base.inputs.money, undefined);
  const mine = money((x) => ((x.reserve = 0.1), (x.target.dollars = 45_000)));
  const taken = withMoney(base.inputs, mine, { washington: true, asOf: "2026-11-30" });
  assert.equal(taken.purchase, 400_000);
  assert.equal(taken.months, 6);
  assert.equal(taken.reserve, 0.1);
  assert.equal(taken.targetProfit, 45_000);
  const live = liveNumbers(base.rehab, base.resale, taken).deal;
  assert.ok(live.lines);
  assert.equal(live.targetProfit, 45_000);
});

test("how heavy the work is, by its cost a square foot, sets the months", () => {
  assert.equal(scopeWeight(30 * 1_800, 1_800), "cosmetic");
  assert.equal(scopeWeight(31 * 1_800, 1_800), "ready");
  assert.equal(scopeWeight(58 * 1_800, 1_800), "ready");
  assert.equal(scopeWeight(59 * 1_800, 1_800), "heavy");
  assert.equal(scopeWeight(40_000, null), "ready");
  assert.equal(monthsFor(T, "cosmetic"), 3);
  assert.equal(monthsFor(T, "ready"), 5);
  assert.equal(monthsFor(T, "heavy"), 7);
});

test("anything read as a person's numbers is held to its bounds, and what is missing is typical", () => {
  assert.deepEqual(clampMoney(null), T);
  assert.deepEqual(clampMoney({}), T);
  assert.deepEqual(clampMoney(structuredClone(T)), T);
  const odd = clampMoney({ pay: "bitcoin", lender: { rate: 9, points: -1, draws: 3.6, interestOn: "never" }, buy: { escrow: null }, hold: { tax: "x" }, crew: -3, target: { share: 2 } });
  assert.equal(odd.pay, "lender");
  assert.equal(odd.lender.rate, 0.4);
  assert.equal(odd.lender.points, 0);
  assert.equal(odd.lender.draws, 4);
  assert.equal(odd.lender.interestOn, "whole");
  assert.equal(odd.buy.escrow, null);
  assert.equal(odd.hold.tax, null);
  assert.equal(odd.crew, -0.5);
  assert.equal(odd.target.share, 0.5);
  assert.ok(sameMoney(T, structuredClone(T)));
  assert.ok(!sameMoney(T, money((x) => (x.lender.rate = 0.1051))));
  assert.ok(!sameMoney(T, money((x) => (x.buy.escrow = 1_200))));
});

test("the reserve is never lent: the loan funds the renovation budget, and the reserve is the flipper's own cash", () => {
  // 90% of 400,000 + 100% of 50,000 (the budget, its 12% reserve of 6,000 left out) = 410,000.
  const lines = moneyCosts(400_000, 900_000, 56_000, 6, T, {}, { reserve: 0.12 });
  near(lines.loan.amount, 410_000);
  near(lines.loan.rehabPart, 50_000);
  near(lines.loan.budget, 50_000);
  near(lines.loan.reserve, 6_000);
  // The reserve is in the cash the deal needs: every cost before the sale, less the loan.
  near(lines.cashNeeded, 400_000 + 56_000 + lines.buy.total + lines.lender.total + lines.hold.total - 410_000);
  // Against lending it: the loan is 6,000 smaller, so the cash needed is that much more, less the interest and points saved.
  const lent = moneyCosts(400_000, 900_000, 56_000, 6, T, {});
  near(lent.loan.amount - lines.loan.amount, 6_000);
  near(lines.cashNeeded - lent.cashNeeded, 6_000 - (lent.lender.total - lines.lender.total));
  assert.ok(lines.profit > lent.profit, "less is borrowed, so less interest and fewer points are paid");
  // A deal's own: evaluateDeal passes its reserve.
  const d: DealInputs = { askingPrice: 400_000, rehab: 50_000, ...termsFromMoney(T, { months: 6, house: {}, from: "typical" }) };
  const deal = evaluateDeal(900_000, d);
  near(deal.lines!.loan.rehabPart, 50_000);
  near(deal.lines!.loan.reserve, 6_000);
});

test("a partner's share is not a cost: the totals add up without it, and it comes off after them", () => {
  const m = money((x) => ((x.pay = "partner"), (x.partnerShare = 0.5)));
  const d: DealInputs = { askingPrice: 400_000, rehab: 50_000, ...termsFromMoney(m, { months: 6, house: { washington: true }, from: "mine" }) };
  const deal = evaluateDeal(700_000, d);
  const L = deal.lines!;
  near(deal.totalCost, deal.purchasePrice + deal.rehabWithReserve + deal.financingCost + deal.closingBuy + deal.holdingCost + deal.closingSell);
  near(deal.totalCost, L.costs);
  near(deal.partnerCut!, (700_000 - deal.totalCost) * 0.5);
  near(deal.profit, 700_000 - deal.totalCost - deal.partnerCut!);
  // The narrative's sum is the total it names.
  const plain = evaluateDeal(700_000, { ...d, money: money((x) => (x.pay = "cash")) });
  assert.equal(plain.partnerCut, undefined);
  near(plain.profit, 700_000 - plain.totalCost);
});

test("choosing a partner's cash starts the partner's share at half; a share already set stays", () => {
  assert.equal(withPay(T, "partner").partnerShare, 0.5);
  assert.equal(withPay(money((x) => (x.partnerShare = 0.3)), "partner").partnerShare, 0.3);
  assert.equal(withPay(T, "cash").partnerShare, 0);
  assert.equal(withPay(T, "partner").pay, "partner");
});

test("the months the rule gives, and the rule said with them", () => {
  assert.deepEqual(monthsRuleFor(T, 24 * 1_800, 1_800), { months: 3, rule: { weight: "cosmetic", perSqft: 24 } });
  assert.deepEqual(monthsRuleFor(T, 45 * 1_800, 1_800), { months: 5, rule: { weight: "ready", perSqft: 45 } });
  assert.deepEqual(monthsRuleFor(T, 90_000, null), { months: 5, rule: { weight: "ready", perSqft: null } });
});

test("no price works: the sentences say how far $0 misses, never a negative offer", () => {
  // A resale that pays back nothing like the work: even a house for nothing misses the target.
  const d: DealInputs = { askingPrice: 150_000, rehab: 300_000, ...termsFromMoney(T, { months: 6, house: {}, from: "typical" }) };
  const deal = evaluateDeal(420_000, d);
  assert.ok(deal.maxAllowableOffer < 0);
  assert.ok(typeof deal.shortAtZero === "number" && deal.shortAtZero > 0);
  near(deal.shortAtZero!, deal.targetProfit! - costsAt(0, 420_000, deal.rehabWithReserve, d).profit);
  assert.doesNotMatch(deal.decidingFactor, /\$-|-\$|Offer \$/);
  assert.match(deal.decidingFactor, /^No price works: even at \$0 the deal is \$[\d,]+ short of the \$60,000 target\. Projected loss \$[\d,]+\.$/);
  // Profitable at the price, still no price makes the target.
  const thin = evaluateDeal(560_000, { ...d, askingPrice: 0, targetProfit: 200_000 });
  if (thin.verdict === "TIGHT" && thin.maxAllowableOffer < 0) assert.match(thin.decidingFactor, /no price works: even at \$0 the deal is \$[\d,]+ short of the \$200,000 target\.$/);
  // The old model says it the same way.
  const rough = evaluateDeal(420_000, { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000, rehab: 300_000 });
  assert.ok(rough.maxAllowableOffer < 0);
  assert.match(rough.decidingFactor, /^No price works: even at \$0 the deal is \$[\d,]+ short/);
});

test("an old deal's no-price sentences are shown in today's words, rebuilt from its own figures; the row is not touched", () => {
  // A deal saved before 2026-11-30 with the six rough numbers, as it was stored: a negative offer in its sentences, no
  // shortAtZero. Its figures are the engine's own (they have not changed); only the words have.
  const oldWords = (deal: ReturnType<typeof evaluateDeal>) => {
    const offer = wholeOffer(deal.maxAllowableOffer);
    const target = deal.targetProfit!;
    return deal.profit > 0
      ? `Profitable but $${fmt(target - deal.profit)} short of the $${fmt(target)} target. Offer $${fmt(offer)} or walk.`
      : `Asking is $${fmt(Math.max(1, Math.round(deal.purchasePrice) - offer))} ABOVE your max offer of $${fmt(offer)}. Projected loss $${fmt(-deal.profit)}.`;
  };
  const stored = (deal: ReturnType<typeof evaluateDeal>, keep: "terms" | "nothing"): Report => {
    const { shortAtZero: _s, ...rest } = deal;
    void _s;
    const old = { ...rest, decidingFactor: oldWords(deal) } as Report["deal"];
    if (keep === "nothing") {
      // Saved before 2026-11-28: no terms and no target kept.
      delete old.terms;
      delete old.targetProfit;
    }
    const narrative = [`VERDICT: ${deal.verdict}. ${old.decidingFactor}`, "The resale is about $400,000.", `Max allowable offer at $${fmt(deal.targetProfit!)} target profit: $${fmt(wholeOffer(deal.maxAllowableOffer))}.`];
    return { deal: old, narrative } as unknown as Report;
  };
  let seed = 7;
  const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let checked = 0;
  for (let i = 0; i < 4_000 && checked < 1_500; i++) {
    const d: DealInputs = {
      ...DEFAULT_DEAL_TERMS,
      askingPrice: 10_000 + r() * 900_000,
      rehab: r() * 400_000,
      hiddenRiskReserve: r() * 0.3,
      holdingMonths: 1 + Math.round(r() * 12),
      monthlyHolding: r() * 3_000,
      financing: { rate: r() * 0.15, ltc: r(), points: r() * 0.04 },
      closingBuyPct: r() * 0.04,
      closingSellPct: r() * 0.09,
      targetProfit: r() * 150_000,
    };
    const now = evaluateDeal(100_000 + r() * 600_000, d);
    if (!(now.maxAllowableOffer < 0)) continue;
    checked++;
    for (const keep of ["terms", "nothing"] as const) {
      const before = stored(now, keep);
      const frozen = JSON.stringify(before);
      const shown = inTodaysWords(before);
      assert.equal(JSON.stringify(before), frozen, "the stored report is not changed");
      assert.equal(shown.deal.decidingFactor, now.decidingFactor, `${keep}: ${before.deal.decidingFactor}`);
      near(shown.deal.shortAtZero!, now.shortAtZero!, 1e-4);
      assert.equal(shown.narrative[0], `VERDICT: ${now.verdict}. ${now.decidingFactor}`);
      assert.equal(shown.narrative[1], "The resale is about $400,000.");
      assert.equal(shown.narrative[2], noPriceNarrative(now.targetProfit!, now.shortAtZero!));
      assert.doesNotMatch(shown.narrative.join(" ") + shown.deal.decidingFactor, /\$-\d/);
      // Every figure as stored.
      const { decidingFactor: _a, shortAtZero: _b, ...figures } = shown.deal;
      const { decidingFactor: _c, ...storedFigures } = before.deal;
      void [_a, _b, _c];
      assert.deepEqual(figures, storedFigures);
    }
  }
  assert.ok(checked >= 500, `only ${checked} deals where no price works`);
  // A deal that has an offer, one already in today's words, and an itemised one pass through as they are.
  const fine = evaluateDeal(700_000, { ...DEFAULT_DEAL_TERMS, askingPrice: 400_000, rehab: 50_000 });
  const report = { deal: fine, narrative: ["x"] } as unknown as Report;
  assert.equal(inTodaysWords(report), report);
  const today = evaluateDeal(300_000, { ...DEFAULT_DEAL_TERMS, askingPrice: 250_000, rehab: 200_000 });
  assert.ok(today.maxAllowableOffer < 0);
  const todayReport = { deal: today, narrative: ["x"] } as unknown as Report;
  assert.equal(inTodaysWords(todayReport), todayReport);
});

test("the months line says whose months they are, and a typed renovation is not 'at typical prices'", () => {
  const rule = { weight: "ready" as const, perSqft: 45.2 };
  // The person's own numbers: "your months", even though 5 is also RenoFlip's starting guess.
  const mine = monthsRuleWords(rule, 5, "mine", "mine");
  assert.equal(mine.theirs, true);
  assert.equal(mine.text, "5 months: a market-ready remodel, by what the work costs (about $45 a square foot at typical prices). Your months for that kind of work, from My numbers; change it here or in My numbers.");
  // The typical numbers: RenoFlip's starting guess.
  const typical = monthsRuleWords(rule, 5, "typical", "typical");
  assert.equal(typical.theirs, false);
  assert.match(typical.text, /RenoFlip's starting guess, not a measured figure; change it here or in My numbers\.$/);
  // Changed here: whose the analysis used.
  assert.equal(monthsRuleWords(rule, 5, "deal", "mine").theirs, true);
  assert.equal(monthsRuleWords(rule, 5, "deal", "typical").theirs, false);
  // A renovation typed (Quick numbers): its own cost a square foot, never "at typical prices".
  const typed = monthsRuleWords({ ...rule, typed: true }, 5, "typical", "typical");
  assert.match(typed.text, /\(the renovation as entered, about \$45 a square foot\)/);
  assert.doesNotMatch(typed.text, /typical prices/);
  // No size known: no cost a square foot.
  assert.equal(monthsRuleWords({ weight: "cosmetic", perSqft: null }, 1, "mine", "mine").text, "1 month: cosmetic work, by what the work costs. Your months for that kind of work, from My numbers; change it here or in My numbers.");
  // The rule says when the renovation was typed, and only then.
  assert.equal(monthsRuleFor(T, 90_000, 2_000, true).rule.typed, true);
  assert.equal("typed" in monthsRuleFor(T, 90_000, 2_000).rule, false);
});

// ---- The audit of 2026-12-02 ----

test("audit RF-02: HOA dues typed for one deal stand over the listing's, zero included; a standing figure is still used only where the listing states none", async () => {
  const house = { hoaMonthly: 90 };
  const at = (m: MoneyTerms, h: { hoaMonthly?: number } = house) => moneyCosts(400_000, 570_000, 40_000, 3, m, h);
  const listing = at(T);
  assert.deepEqual([listing.hold.hoa, listing.hold.hoaFrom, listing.hold.hoaListed], [90, "listing", null]);
  // My numbers' own figure, as it always was: for a house whose listing states none.
  const standing = at(money((x) => (x.hold.hoa = 180)));
  assert.deepEqual([standing.hold.hoa, standing.hold.hoaFrom, at(money((x) => (x.hold.hoa = 180)), {}).hold.hoa], [90, "listing", 180]);
  // Typed for this deal: $180 in place of the listing's $90, over 3 months, is $270 more cost and $270 less profit.
  const own = at(money((x) => ((x.hold.hoa = 180), (x.hold.hoaOwn = true))));
  assert.deepEqual([own.hold.hoa, own.hold.hoaFrom, own.hold.hoaListed], [180, "mine", 90]);
  near(own.hold.total - listing.hold.total, 270);
  near(own.costs - listing.costs, 270);
  near(listing.profit - own.profit, 270);
  near(own.cashNeeded - listing.cashNeeded, 270);
  // A typed zero is a figure: no dues, where the listing states $90.
  const zero = at(money((x) => ((x.hold.hoa = 0), (x.hold.hoaOwn = true))));
  assert.deepEqual([zero.hold.hoa, zero.hold.hoaFrom, zero.hold.hoaListed], [0, "mine", 90]);
  near(listing.profit - zero.profit, -270);
  // Kept as the document says it, and only where it says true; two sets of numbers that differ by it are not the same.
  assert.equal(clampMoney(money((x) => (x.hold.hoaOwn = true))).hold.hoaOwn, true);
  assert.equal("hoaOwn" in clampMoney(T).hold, false);
  assert.equal("hoaOwn" in clampMoney({ ...T, hold: { ...T.hold, hoaOwn: "yes" } }).hold, false);
  assert.equal(sameMoney(T, money((x) => (x.hold.hoaOwn = true))), false);
  // A saved scenario may carry it (lib/numbers/schema.ts): true or false, nothing else.
  const { readMoney } = await import("../numbers/schema");
  const sent = (hoaOwn: unknown) => readMoney({ ...T, hold: { ...T.hold, hoa: 180, hoaOwn } });
  const kept = sent(true);
  assert.ok(kept.ok && kept.money.hold.hoaOwn === true && kept.money.hold.hoa === 180);
  assert.equal(sent("yes").ok, false);
});

test("audit RF-04: the cash a view needs is that view's own: on the downside what the work runs over is cash, the loan being sized on the plan", () => {
  const x: StudioInputs = withMoney({ purchase: 400_000, months: 3, reserve: 0.12, targetProfit: 60_000, ltc: 0.9, rate: 0.105, points: 0.02, monthlyHolding: 600, closingBuyPct: 0.015, closingSellPct: 0.08 } as StudioInputs, T, { hoaMonthly: 90 });
  const live = liveNumbers(36_000, 570_000, x);
  const work = live.deal.rehabWithReserve;
  near(work, 36_000 * 1.12);
  // The loan does not grow with the work: all of the 20% over is the buyer's own cash.
  near(live.cashOnDownside - live.cashNeeded, work * 0.2, 0.01);
  near(work * 0.2, 8_064, 0.01);
  // One month longer: a month more of holding costs and loan interest out of pocket.
  assert.ok(live.cashWithMonth > live.cashNeeded);
  near(live.cashWithMonth - live.cashNeeded, live.oneMoreMonth.cost, 0.01);
});

test("audit RF-04, the six rough terms: a stressed deal's cash takes off the loan its costs were worked out with (the review of 2026-12-02)", () => {
  const x = { purchase: 400_000, months: 3, reserve: 0.12, targetProfit: 60_000, ltc: 0.9, rate: 0.105, points: 0.02, monthlyHolding: 600, closingBuyPct: 0.015, closingSellPct: 0.08 } as StudioInputs;
  const live = liveNumbers(36_000, 570_000, x);
  assert.equal(live.deal.lines, undefined, "no itemised terms: the rough model");
  const d = dealInputs(36_000, x);
  const work = live.deal.rehabWithReserve;
  const down = costsAt(x.purchase, 570_000 * 0.9, work * 1.2, d, { resale: 570_000, rehab: work });
  // On rough terms the loan is a share of the price and the work whatever they are: its interest and points were
  // charged on the larger loan, so the larger loan is what is taken off.
  near(live.cashOnDownside, down.total - down.closingSell - x.ltc * (x.purchase + work * 1.2), 0.01);
  near(live.cashNeeded, live.deal.totalCost - live.deal.closingSell - x.ltc * (x.purchase + work), 0.01);
  assert.ok(live.cashOnDownside > live.cashNeeded && live.cashOnDownside - live.cashNeeded < work * 0.2, "the lender funds its share of the overrun here");
});

test("standing numbers never carry what only one deal may say: My numbers stores and opens without the deal's own HOA mark (the review of 2026-12-02)", async () => {
  const { standingMoney } = await import("./money");
  const marked = money((x) => ((x.hold.hoa = 180), (x.hold.hoaOwn = true)));
  assert.deepEqual(["hoaOwn" in standingMoney(marked).hold, standingMoney(marked).hold.hoa, standingMoney(T)], [false, 180, T]);
  const { personFromStored } = await import("../numbers/terms");
  const opened = personFromStored(JSON.stringify(marked));
  assert.deepEqual([opened.saved, "hoaOwn" in opened.money.hold, opened.money.hold.hoa], [true, false, 180]);
  // Saved through the API with the mark: kept without it, so a listing's own dues are still used for every deal.
  const { createNumbersHandlers } = await import("../api/numbers");
  const rows = new Map<string, string>();
  const api = createNumbersHandlers({ userId: async () => "ann", store: { read: async (id) => rows.get(id) ?? null, write: async (id, data) => void rows.set(id, data), remove: async (id) => void rows.delete(id) } });
  const res = await api.PUT(new Request("http://x/api/v1/numbers", { method: "PUT", body: JSON.stringify({ money: marked }) }));
  const body = (await res.json()) as { money: MoneyTerms; saved: boolean };
  assert.deepEqual([res.status, "hoaOwn" in body.money.hold, "hoaOwn" in (JSON.parse(rows.get("ann")!) as MoneyTerms).hold], [200, false, false]);
  const at = moneyCosts(400_000, 570_000, 40_000, 3, body.money, { hoaMonthly: 90 });
  assert.deepEqual([at.hold.hoa, at.hold.hoaFrom], [90, "listing"]);
});
