/**
 * A result when no sold prices could be had for the house (2026-11-30, the owner: "why its say demo every whare ? users
 * will think its demo not real just exsemple"). Until then such a house got the demo's made-up house and made-up sales,
 * and every number built on them said DEMO. Now nothing is made up: the result holds what is real (the house as the
 * listing gives it, the photo reading, the renovation's cost) and no value at all, and the person finishes the math by
 * entering the resale value they expect after the work.
 *
 * That number is theirs. It is called "your resale value" wherever it is shown, no figure worked from it is ever a bare
 * GO (where the numbers work the verdict is WORKS, "Works by your resale value"), and nothing says what a part of the
 * work adds to it: a line's share of the
 * uplift is drawn between the house as it is and the sold homes it is compared with, and here there are none.
 *
 * Pure: no React, no network. The same function builds the report in the browser (as the person types) and on the
 * server (when a deal is saved), so the two never differ.
 */
import { isStateCode, readStateCosts } from "./states";
import type { ArvEstimate, DealResult, DealTerms, GateReason, NoPhotos, PropertyFacts, RehabRange, Report, RiskFlag } from "./types";
import { evaluateDeal, fmt, wholeOffer } from "./deal";
import { OWN_RESALE_REASON, worksByOwnResale } from "./gate";
import type { RenovationPlan } from "./renovation";
import { clampMoney, type HouseMoney, type MonthsRule } from "./money";
import { keptNoPhotos } from "./no-photos-mark";

/** What a no-sold-prices result is worked from: everything a report holds that needs no sale. */
export interface NoSalesBase {
  subject: PropertyFacts;
  asOf: string;
  /** The renovation as the condition alone would price it (Report.rehab). */
  rehab: RehabRange;
  askingPrice: number;
  /** The deal's terms; `rehab` is the plan's cost before the reserve. */
  terms: DealTerms;
  riskFlags: RiskFlag[];
  /** The reasons that hold without a resale value: what the photos show, what the renovation costs. */
  narrative: string[];
  /** No photos were read: the work is the person's deal finder repair choice (Report.noPhotos). Absent: read from photos. */
  noPhotos?: NoPhotos;
}

/** The range a resale value may take (the same as Deal Studio's own typed resale, lib/engine/advisor.ts). */
export const OWN_RESALE_BOUNDS = { min: 1, max: 50_000_000 };

export const validOwnResale = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= OWN_RESALE_BOUNDS.min && v <= OWN_RESALE_BOUNDS.max;

/** Why no figure worked on the person's own resale value is a GO. */
export function ownResaleReason(): GateReason {
  return OWN_RESALE_REASON;
}

/** The deal has no resale value yet: the person has not entered one. Nothing that rests on it is a number. */
export const needsResale = (deal: Pick<DealResult, "resaleBasis" | "arv"> | null | undefined): boolean => deal?.resaleBasis === "own" && !Number.isFinite(deal.arv);

/** The deal is worked on the person's own resale value. */
export const onOwnResale = (deal: Pick<DealResult, "resaleBasis"> | null | undefined): boolean => deal?.resaleBasis === "own";

/** The value part of a report that has no sold homes behind it: the person's number, and nothing drawn from sales. */
function ownValue(resale: number): ArvEstimate {
  return {
    compBased: resale,
    point: resale,
    low: resale,
    high: resale,
    spreadPct: 0,
    // No comparable sales: no level is claimed for the person's own number (not LOW, which would say the sales were weak).
    confidence: "own",
    comps: [],
    criteriaUsed: { radiusMiles: 0, months: 0, sqftTolerance: 0 },
    ceiling: null,
    cappedByCeiling: false,
    leftOut: { outliers: 0, overAdjusted: 0, lotSales: 0 },
    conditionKnown: false,
    lowBecause: [],
  };
}

export const NO_SOLD_PRICES_FLAG = "NO_SOLD_PRICES";

/** The subject of a result that is about no house at all: Quick numbers on the person's own figures. */
export const OWN_NUMBERS_ID = "own-numbers";

/** Whether a base is Quick numbers' (the person's own figures, no house looked up or read). */
export const isOwnNumbers = (base: Pick<NoSalesBase, "subject">): boolean => base.subject.id === OWN_NUMBERS_ID;

/**
 * Quick numbers on the person's own figures (a deployment with real data connected runs nothing on made-up sales): a
 * price, a renovation and the terms, about no particular house. The resale value is theirs, like the rest.
 */
export function ownNumbersBase(input: { asOf: string; askingPrice: number; terms: DealTerms }): NoSalesBase {
  return {
    subject: { id: OWN_NUMBERS_ID, lat: 0, lng: 0, submarket: "", sqft: 0, lotSqft: null, beds: null, baths: null, yearBuilt: null, garage: null, condition: "average" },
    asOf: input.asOf,
    rehab: { low: input.terms.rehab, likely: input.terms.rehab, high: input.terms.rehab },
    askingPrice: input.askingPrice,
    terms: input.terms,
    riskFlags: [],
    narrative: [`Renovation: $${fmt(input.terms.rehab)}, the figure you entered, before the reserve.`],
  };
}

/**
 * The report on the person's own resale value. `resale` null: they have not entered one. Then the deal holds the price,
 * the renovation and the costs that do not depend on the sale, and every figure that does (the offer, the profit, the
 * downside) is not a number: a screen shows words in their place (needsResale), never a figure.
 */
export function ownResaleReport(base: NoSalesBase, resale: number | null): Report {
  const inputs = { ...base.terms, askingPrice: base.askingPrice };
  const flag: RiskFlag = {
    code: NO_SOLD_PRICES_FLAG,
    message: "No sold prices were found for this house, so nothing here is checked against comparable sales. Look up recent sales of renovated homes like it nearby, or ask an agent, before you offer.",
    basis: "sales",
  };
  // Quick numbers is about no house: there is nothing that was looked for and not found.
  const riskFlags = isOwnNumbers(base) ? [...base.riskFlags] : [...base.riskFlags, flag];
  if (resale === null || !validOwnResale(resale)) {
    const blank = evaluateDeal(Number.NaN, inputs);
    const decidingFactor = isOwnNumbers(base) ? "The offer and the profit need a resale value." : "The offer and the profit need a resale value: RenoFlip found no sold prices for this house.";
    // (A verdict there is none of: the type needs a value, and no screen shows it while the resale is missing.)
    const deal: DealResult = { ...blank, verdict: "PASS", decidingFactor, sensitivity: [], resaleBasis: "own" };
    return { subject: base.subject, asOf: base.asOf, arv: ownValue(Number.NaN), rehab: base.rehab, deal, riskFlags, narrative: [decidingFactor, ...base.narrative], ...(base.noPhotos ? { noPhotos: base.noPhotos } : {}) };
  }
  const deal: DealResult = { ...evaluateDeal(resale, inputs), resaleBasis: "own" };
  const narrative = [
    `VERDICT: ${deal.verdict}. ${deal.decidingFactor}`,
    ...base.narrative,
    isOwnNumbers(base)
      ? `Resale $${fmt(resale)} is the value you entered: these are your own numbers, and RenoFlip looked nothing up to check them against.`
      : `Resale $${fmt(resale)} is the value you entered. No sold prices were found for this house, so it is not checked against comparable sales, and nothing here says what each part of the work adds to it.`,
    `Deal: purchase $${fmt(deal.purchasePrice)} + rehab $${fmt(deal.rehabWithReserve)} + holding $${fmt(deal.holdingCost)} + financing $${fmt(deal.financingCost)} + closing $${fmt(deal.closingBuy + deal.closingSell)} = $${fmt(deal.totalCost)} all-in against your resale value $${fmt(deal.arv)}.`,
    `Max allowable offer at $${fmt(inputs.targetProfit)} target profit: $${fmt(wholeOffer(deal.maxAllowableOffer))}.`,
  ];
  // The numbers may work, by the person's number: said as that ("Works by your resale value"), never as a bare GO.
  return worksByOwnResale({ subject: base.subject, asOf: base.asOf, arv: ownValue(resale), rehab: base.rehab, deal, riskFlags, narrative, ...(base.noPhotos ? { noPhotos: base.noPhotos } : {}) });
}

/**
 * The plan as Deal Studio's advisor works it on the person's own resale value: the costs as priced, and no value side.
 * Every scope sells for the number the person entered (they change it themselves if a scope would sell for another),
 * and no line is said to add anything.
 */
export function ownPlan(plan: RenovationPlan, resale: number): RenovationPlan {
  return {
    ...plan,
    basis: plan.basis ? { ...plan.basis, arvPoint: resale, asIsValue: resale, uplift: 0, cap: null } : undefined,
    afterPlanValue: resale,
    fullValue: resale,
    leftBelowPar: [],
    asIsValue: resale,
    uplift: 0,
  };
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown): v is number | null => v === null || num(v);

/**
 * The itemised terms of a base worked out with the person's numbers (My numbers, lib/engine/money.ts), held to their
 * shape: the lines through clampMoney (as Deal Studio reads them), the house's own facts, the crew's share and the
 * months rule only as their known kinds. A base without them is worked with the six rough numbers, as before.
 */
function itemised(t: Record<string, unknown>): Partial<DealTerms> {
  if (!t.money || typeof t.money !== "object") return {};
  const h = t.house as Record<string, unknown> | null | undefined;
  const house: HouseMoney | undefined =
    h && typeof h === "object"
      ? {
          ...(typeof h.washington === "boolean" ? { washington: h.washington } : {}),
          ...(isStateCode(h.state) ? { state: h.state } : {}),
          ...(readStateCosts(h.stateCosts) ? { stateCosts: readStateCosts(h.stateCosts) } : {}),
          ...(typeof h.asOf === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h.asOf) ? { asOf: h.asOf } : {}),
          ...(numOrNull(h.taxAnnual) && h.taxAnnual !== undefined ? { taxAnnual: h.taxAnnual } : {}),
          ...(h.taxSource === "record" || h.taxSource === "listing" ? { taxSource: h.taxSource } : {}),
          ...(numOrNull(h.taxYear) && h.taxYear !== undefined ? { taxYear: h.taxYear } : {}),
          ...(numOrNull(h.hoaMonthly) && h.hoaMonthly !== undefined ? { hoaMonthly: h.hoaMonthly } : {}),
        }
      : undefined;
  const crew = num(t.crew) && t.crew > -1 && t.crew < 1 ? t.crew : undefined;
  const r = t.monthsRule as Record<string, unknown> | null | undefined;
  const monthsRule: MonthsRule | undefined =
    r && typeof r === "object" && (r.weight === "cosmetic" || r.weight === "ready" || r.weight === "heavy") && numOrNull(r.perSqft)
      ? { weight: r.weight, perSqft: r.perSqft ?? null, ...(r.typed === true ? { typed: true as const } : {}) }
      : undefined;
  return {
    money: clampMoney(t.money),
    ...(house ? { house } : {}),
    ...(t.moneyFrom === "mine" || t.moneyFrom === "typical" ? { moneyFrom: t.moneyFrom } : {}),
    ...(monthsRule ? { monthsRule } : {}),
    ...(crew !== undefined && crew !== 0 ? { crew } : {}),
  };
}

/**
 * A base as a browser sends it back to be saved, held to its shape: numbers where numbers belong, text of sane length.
 * Null when it is not one. (The numbers themselves are the browser's word, as a saved result's always are.)
 */
export function readNoSalesBase(raw: unknown): NoSalesBase | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const s = b.subject as Record<string, unknown> | null | undefined;
  const t = b.terms as Record<string, unknown> | null | undefined;
  const r = b.rehab as Record<string, unknown> | null | undefined;
  if (!s || typeof s !== "object" || !t || typeof t !== "object" || !r || typeof r !== "object") return null;
  const f = t.financing as Record<string, unknown> | null | undefined;
  const conditions = ["distressed", "dated", "average", "updated", "renovated"];
  if (typeof s.id !== "string" || !num(s.lat) || !num(s.lng) || typeof s.submarket !== "string" || !num(s.sqft) || !(s.sqft >= 0)) return null;
  if (!numOrNull(s.lotSqft) || !numOrNull(s.beds) || !numOrNull(s.baths) || !numOrNull(s.yearBuilt) || !numOrNull(s.garage) || !conditions.includes(s.condition as string)) return null;
  if (typeof b.asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.asOf) || !num(b.askingPrice) || !(b.askingPrice > 0)) return null;
  if (!num(r.low) || !num(r.likely) || !num(r.high)) return null;
  if (!f || typeof f !== "object" || !num(f.rate) || !num(f.ltc) || !num(f.points)) return null;
  if (!num(t.rehab) || !(t.rehab >= 0) || !num(t.hiddenRiskReserve) || !num(t.holdingMonths) || !num(t.monthlyHolding) || !num(t.closingBuyPct) || !num(t.closingSellPct) || !num(t.targetProfit)) return null;
  const flags = Array.isArray(b.riskFlags) ? b.riskFlags : [];
  const riskFlags: RiskFlag[] = [];
  for (const x of flags.slice(0, 60)) {
    const fl = x as Record<string, unknown> | null;
    if (!fl || typeof fl.code !== "string" || typeof fl.message !== "string") return null;
    // The flag this module adds itself is not taken from the browser: it would be said twice.
    if (fl.code === NO_SOLD_PRICES_FLAG) continue;
    const basis = ["photos", "listing", "caller", "record", "sales"].includes(fl.basis as string) ? (fl.basis as RiskFlag["basis"]) : undefined;
    riskFlags.push({ code: fl.code.slice(0, 60), message: fl.message.slice(0, 2_000), ...(basis ? { basis } : {}) });
  }
  const narrative = (Array.isArray(b.narrative) ? b.narrative : []).filter((x): x is string => typeof x === "string").slice(0, 20).map((x) => x.slice(0, 2_000));
  // No photos read (a deal finder home): a mark is kept as one of the three repairs, whatever shape it came in; one that
  // is there is never dropped (no-photos-mark.ts).
  const mark = keptNoPhotos(b.noPhotos, s.condition);
  const noPhotos: { noPhotos?: NoPhotos } = mark ? { noPhotos: mark } : {};
  return {
    subject: { id: s.id.slice(0, 200), lat: s.lat, lng: s.lng, submarket: s.submarket.slice(0, 100), sqft: s.sqft, lotSqft: s.lotSqft, beds: s.beds, baths: s.baths, yearBuilt: s.yearBuilt, garage: s.garage, condition: s.condition as PropertyFacts["condition"] },
    asOf: b.asOf,
    rehab: { low: r.low, likely: r.likely, high: r.high },
    askingPrice: b.askingPrice,
    terms: { rehab: t.rehab, hiddenRiskReserve: t.hiddenRiskReserve, holdingMonths: t.holdingMonths, monthlyHolding: t.monthlyHolding, financing: { rate: f.rate, ltc: f.ltc, points: f.points }, closingBuyPct: t.closingBuyPct, closingSellPct: t.closingSellPct, targetProfit: t.targetProfit , ...itemised(t) },
    riskFlags,
    narrative,
    ...noPhotos,
  };
}
