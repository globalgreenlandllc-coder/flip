/**
 * The public flip calculator's arithmetic (/house-flipping-calculator, 2026-12-02): a visitor's own price, renovation,
 * resale value, months and state, worked with the same engine a result uses (lib/engine/studio.ts liveNumbers on
 * lib/engine/money.ts), from the typical lender, closing and holding numbers a person with no numbers of their own
 * gets (TYPICAL_MONEY), and what the house's state changes in them (lib/engine/states.ts: the tax on the sale, the
 * typical insurance and property tax, who customarily pays the owner's title policy), exactly as a result for a house
 * in that state has them. The few numbers a visitor may change here (how the flip is paid for, the rate, the points,
 * the share of the price lent, the agents' commission, the reserve, their own transfer tax rate in place of the
 * state's) are held inside the engine's own bounds (clampMoney), so the calculator cannot be given a number the app
 * itself would refuse.
 *
 * It is what Quick numbers does in the workspace on a person's own figures, without an account: no photo is read, no
 * sold price is looked up, nothing is asked of a paid service and nothing is counted against anyone. It is arithmetic.
 *
 * What it shows is what a result shows: the deal's table in whole dollars that add up (lib/engine/shown.ts shownDeal),
 * and the itemised lines themselves, which the page hands to the app's own table (components/numbers/lines-table.tsx).
 * The same functions give the worked example of /guides/maximum-allowable-offer, so the guide and the calculator
 * cannot disagree, and both agree with a result's own screen.
 *
 * Pure: no React, no network, no clock (the day is given).
 */
import { wholeOffer } from "../engine/deal";
import { dealStanding, type Standing } from "../engine/deal-line";
import { MONEY_BOUNDS, TYPICAL_MONEY, clampMoney, termsFromMoney, type HouseMoney, type MoneyLines, type MoneyTerms } from "../engine/money";
import { shownDeal, type ShownDeal } from "../engine/shown";
import { isStateCode, stateCostsFor } from "../engine/states";
import { STUDIO_BOUNDS, clampInputs, liveNumbers, type LiveNumbers, type StudioInputs } from "../engine/studio";

export interface CalcInput {
  /** The price paid for the house. */
  price: number;
  /** The renovation as the visitor prices it, before the reserve. */
  rehab: number;
  /** What the house is expected to sell for after the work. */
  resale: number;
  /** Months from purchase to sale. */
  months: number;
  /** The profit wanted, in dollars: what the offer limit is worked back from. */
  target: number;
  /** Paid for with a loan (the typical lender's terms, three of them changeable below) or all in cash. */
  loan: boolean;
  /** The state the house is in (two letters): it decides the tax on the sale and the typical insurance, property tax and title custom. */
  state: string;
  /** Outside Washington: the visitor's own transfer tax rates stand in place of the state's table, on the sale and on the purchase. */
  ownTax: boolean;
  /** The rate on the sale, as a share of the resale (0.01 = 1%). Counted only with `ownTax`, outside Washington. */
  transferTax: number;
  /** The rate on the purchase (a tax the buyer pays), as a share of the price. Counted only with `ownTax`, outside Washington. */
  buyTax: number;
  /** The loan's annual interest rate. */
  rate: number;
  /** The loan's points, as a share of the loan. */
  points: number;
  /** The share of the purchase price the lender funds. */
  purchaseShare: number;
  /** The agents' commission on the sale, as a share of the resale. */
  commission: number;
  /** The reserve added to the renovation. */
  reserve: number;
}

/** The calculator's starting example: a made-up house (the same figures as the home page's sample at its market-ready level). */
export const EXAMPLE = { price: 410_000, rehab: 58_000, resale: 635_000, months: 5 } as const;
/** The state the example is in: where the typical numbers themselves are from. */
export const EXAMPLE_STATE = "WA";

/** What a field may hold: the engine's own bounds where it has them. */
export const CALC_BOUNDS = {
  price: STUDIO_BOUNDS.purchase,
  rehab: { min: 0, max: 10_000_000 },
  resale: { min: 0, max: 50_000_000 },
  months: STUDIO_BOUNDS.months,
  target: STUDIO_BOUNDS.targetProfit,
  transferTax: MONEY_BOUNDS.sell.transferTax,
  buyTax: MONEY_BOUNDS.buy.transferTax,
  rate: MONEY_BOUNDS.lender.rate,
  points: MONEY_BOUNDS.lender.points,
  purchaseShare: MONEY_BOUNDS.lender.purchaseShare,
  commission: MONEY_BOUNDS.sell.commission,
  reserve: { min: 0, max: 1 },
} as const;

export type CalcNumber = keyof typeof CALC_BOUNDS;

/** The example, with the typical numbers: where the calculator starts. */
export function startInput(): CalcInput {
  const m = TYPICAL_MONEY;
  return {
    ...EXAMPLE,
    target: m.target.dollars,
    loan: m.pay === "lender" || m.pay === "private",
    state: EXAMPLE_STATE,
    ownTax: false,
    transferTax: 0,
    buyTax: 0,
    rate: m.lender.rate,
    points: m.lender.points,
    purchaseShare: m.lender.purchaseShare,
    commission: m.sell.commission,
    reserve: m.reserve,
  };
}

const held = (value: number, b: { min: number; max: number }) => Math.min(b.max, Math.max(b.min, Number.isFinite(value) ? value : b.min));

/** Every number inside its bounds; the months a whole number; the state one of the fifty-one, else the example's. */
export function clampCalc(i: CalcInput): CalcInput {
  const out = { ...i, loan: i.loan === true, ownTax: i.ownTax === true, state: isStateCode(i.state) ? i.state : EXAMPLE_STATE };
  for (const k of Object.keys(CALC_BOUNDS) as CalcNumber[]) out[k] = held(out[k], CALC_BOUNDS[k]);
  out.months = Math.round(out.months);
  return out;
}

/**
 * The starting input with what an address's query gives laid over it ("?price=380000&renovation=45000&state=OH"):
 * whole dollars and whole months only, each inside its bounds, and a state by its two letters; anything else is passed
 * over. So a link from the renovation estimator can hand its total over, and nothing a link says can put the calculator
 * outside what the fields allow.
 */
export function inputFromQuery(query: Record<string, string | string[] | undefined>): CalcInput {
  const out = startInput();
  const text = (name: string): string | null => {
    const raw = query[name];
    const t = Array.isArray(raw) ? raw[0] : raw;
    return typeof t === "string" ? t : null;
  };
  const fields: [string, "price" | "rehab" | "resale" | "months"][] = [["price", "price"], ["renovation", "rehab"], ["resale", "resale"], ["months", "months"]];
  for (const [name, key] of fields) {
    const t = text(name);
    const n = t !== null && /^\d{1,9}$/.test(t) ? Number(t) : null;
    if (n !== null && n >= CALC_BOUNDS[key].min && n <= CALC_BOUNDS[key].max && (key !== "months" || n >= 1)) out[key] = n;
  }
  const state = text("state");
  if (state !== null && /^[A-Z]{2}$/.test(state) && isStateCode(state)) out.state = state;
  return out;
}

/**
 * The typical numbers with the visitor's own laid over them, inside the engine's bounds. The visitor's own transfer
 * tax rates stand only outside Washington (Washington's excise tax is its own table, whatever a rate says); without
 * them the taxes are the house's state's, as RenoFlip's table has them.
 */
export function moneyOf(input: CalcInput): MoneyTerms {
  const i = clampCalc(input);
  const m = TYPICAL_MONEY;
  const own = i.ownTax && i.state !== "WA";
  return clampMoney({
    ...m,
    pay: i.loan ? "lender" : "cash",
    lender: { ...m.lender, rate: i.rate, points: i.points, purchaseShare: i.purchaseShare },
    buy: { ...m.buy, transferTax: own ? i.buyTax : null },
    sell: { ...m.sell, commission: i.commission, transferTax: own ? i.transferTax : null },
    target: { dollars: i.target, share: 0 },
    reserve: i.reserve,
  });
}

/**
 * What the house says about its costs: its state, and what the state changes in the money as RenoFlip's tables have it
 * today, in the shape a result keeps (lib/numbers/terms.ts houseMoney, for a house whose state is known). `asOf`: the
 * day (YYYY-MM-DD); the sale is taken to close that day plus the months.
 */
export function houseOf(input: CalcInput, asOf: string): HouseMoney {
  const { state } = clampCalc(input);
  const costs = stateCostsFor(state, "house");
  return { washington: state === "WA", state, ...(costs ? { stateCosts: costs } : {}), asOf };
}

/** The engine's inputs for a visitor's numbers. */
export function studioInputs(input: CalcInput, asOf: string): StudioInputs {
  const i = clampCalc(input);
  const t = termsFromMoney(moneyOf(i), { months: i.months, house: houseOf(i, asOf), from: "typical" });
  return clampInputs({
    purchase: i.price,
    months: i.months,
    targetProfit: t.targetProfit,
    rate: t.financing.rate,
    ltc: t.financing.ltc,
    points: t.financing.points,
    monthlyHolding: t.monthlyHolding,
    closingBuyPct: t.closingBuyPct,
    closingSellPct: t.closingSellPct,
    reserve: t.hiddenRiskReserve,
    money: t.money,
    ...(t.house ? { house: t.house } : {}),
  });
}

export interface CalcResult {
  input: CalcInput;
  live: LiveNumbers;
  /** Every cost as the engine itemised it: what the app's own table reads. */
  lines: MoneyLines;
  /** The deal's table in whole dollars that add up, as a result shows it: resale − total = profit. */
  shown: ShownDeal;
  /** The reserve added to the renovation, in dollars. */
  reserve: number;
  /** The most to pay for the target profit, in whole dollars (rounded down, as every screen shows it). Below zero: none. */
  offer: number;
  /** Where the deal stands, by a result's own rule. */
  standing: Standing;
  /** The worst of the verdict's nine cases: resale 10% lower with the work (and its reserve) 20% higher. */
  downside: number;
  /** That downside held one month longer. */
  downsideLater: number;
}

/** A visitor's deal, worked out. */
export function flipCalc(input: CalcInput, asOf: string): CalcResult {
  const i = clampCalc(input);
  const live = liveNumbers(i.rehab, i.resale, studioInputs(i, asOf));
  const d = live.deal;
  if (!d.lines) throw new Error("the calculator works with itemised numbers only");
  return {
    input: i,
    live,
    lines: d.lines,
    shown: shownDeal(d),
    reserve: d.rehabWithReserve - i.rehab,
    offer: wholeOffer(d.maxAllowableOffer),
    standing: dealStanding({ profit: d.profit, targetProfit: d.targetProfit, purchasePrice: d.purchasePrice, maxAllowableOffer: d.maxAllowableOffer, worstCaseProfit: d.worstCaseProfit }),
    downside: d.worstCaseProfit,
    downsideLater: live.downsideWithMonth,
  };
}

/**
 * The quick rule: 70% of the resale value, less the repairs. A rule of thumb, shown beside the itemised limit so the
 * difference can be seen; RenoFlip never uses it to work a deal.
 */
export const SEVENTY_RULE = 0.7;
export function seventyRuleOffer(resale: number, rehab: number): number {
  return resale * SEVENTY_RULE - rehab;
}

/**
 * The guide's three made-up houses (/guides/maximum-allowable-offer): the example, a cheaper house and a dearer one,
 * each with its own renovation and hold, all in the example's state. Only these inputs are chosen; what the guide says
 * of them (which way the 70% rule misses, and by how much) is worked out by `flipCalc` when the page is read, and a
 * test holds the directions.
 */
export const GUIDE_HOUSES: { id: "example" | "cheaper" | "dearer"; name: string; resale: number; rehab: number; months: number }[] = [
  { id: "cheaper", name: "A cheaper house", resale: 250_000, rehab: 45_000, months: 4 },
  { id: "example", name: "The example", resale: EXAMPLE.resale, rehab: EXAMPLE.rehab, months: EXAMPLE.months },
  { id: "dearer", name: "A dearer house", resale: 1_400_000, rehab: 150_000, months: 8 },
];

export interface RuleComparison {
  id: (typeof GUIDE_HOUSES)[number]["id"];
  name: string;
  resale: number;
  rehab: number;
  months: number;
  /** 70% of the resale less the repairs, in whole dollars. */
  rule: number;
  /** The itemised limit for the typical target profit, in whole dollars. */
  limit: number;
  /** The profit made by paying what the rule says. */
  profitAtRule: number;
  /** What the rule's 30% of the resale comes to, and what the costs besides the house and the work really are at the rule's price. */
  thirty: number;
  otherCosts: number;
}

/** Each of the guide's houses by the 70% rule and by the itemised costs, with the typical numbers. */
export function ruleComparisons(asOf: string): RuleComparison[] {
  return GUIDE_HOUSES.map((h) => {
    const base = { ...startInput(), resale: h.resale, rehab: h.rehab, months: h.months };
    // The rule is plain arithmetic on whole dollars: to the nearest dollar (70% of 1,400,000 is not quite 980,000 in a computer's arithmetic).
    const rule = Math.round(seventyRuleOffer(h.resale, h.rehab));
    const at = flipCalc({ ...base, price: rule }, asOf);
    return {
      ...h,
      rule,
      limit: at.offer,
      profitAtRule: at.live.deal.profit,
      thirty: h.resale * (1 - SEVENTY_RULE),
      // Everything the sale pays for besides the price and the renovation as entered: the reserve, buying, the loan, holding, selling.
      otherCosts: at.live.deal.totalCost - rule - h.rehab,
    };
  });
}

/** What one change does to the example's offer limit, in whole dollars: the guide's "what moves the limit". */
export function limitMoves(asOf: string): { id: string; change: string; moves: number }[] {
  const s = startInput();
  const base = flipCalc(s, asOf).offer;
  const move = (id: string, change: string, x: Partial<CalcInput>) => ({ id, change, moves: flipCalc({ ...s, ...x }, asOf).offer - base });
  return [
    move("rehab", "$10,000 more renovation", { rehab: s.rehab + 10_000 }),
    move("resale", "A resale value $10,000 lower", { resale: s.resale - 10_000 }),
    move("target", "$10,000 more profit wanted", { target: s.target + 10_000 }),
    move("months", "One more month to sell", { months: s.months + 1 }),
    move("rate", "An interest rate one percentage point higher", { rate: s.rate + 0.01 }),
    move("cash", "Paying all cash, no loan", { loan: false }),
  ];
}
