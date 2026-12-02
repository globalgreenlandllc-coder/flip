/**
 * Deal Studio's numbers (2026-11-28): the deal of a result worked again as the person changes the price, the
 * timeline, the target or the assumptions, in the browser, with the same engine the server used. Nothing here asks
 * the server, an AI or a data provider: it is arithmetic on what the result already holds.
 *
 * What never changes here is the resale value. It is what the analysis found (after the planned renovation for a
 * full analysis, fully renovated for Quick numbers: DealResult.resaleBasis). A price, a month or a rate says nothing
 * about what the house sells for, so none of them moves it.
 *
 * A result can be worked again only when it carries the terms it was worked out with (DealResult.terms) and those
 * terms give back its own profit. A deal saved before the terms were kept, or one whose numbers do not come back,
 * opens as it was analysed and cannot be changed (the owner's decision of 2026-11-28).
 *
 * Pure: no React, no network.
 */
import type { DealInputs, DealResult, GateReason, Report } from "./types";
import { costsAt, evaluateDeal } from "./deal";
import { SCOPE_WORDS, clampMoney, sameMoney, usualState, washingtonOf, type HouseMoney, type MoneyTerms, type MonthsRule } from "./money";
import { isStateCode, readStateCosts, stateCostsFor, stateOf } from "./states";
import { gateReasons, photoReasons, resaleAboveFullReason, withReasons, worksByOwnResale } from "./gate";

/** What the person can change in PR 1 of Deal Studio. Rates are fractions (0.11 = 11%). */
export interface StudioInputs {
  /** The price paid. */
  purchase: number;
  /** Months from purchase to sale. */
  months: number;
  /** The profit the maximum offer is solved for. */
  targetProfit: number;
  /** Annual interest rate. */
  rate: number;
  /** Loan-to-cost: the share of purchase and renovation the lender funds. */
  ltc: number;
  /** Loan points, as a fraction of the loan. */
  points: number;
  /** Taxes, insurance and utilities a month. */
  monthlyHolding: number;
  /** Buying costs, as a fraction of the price. */
  closingBuyPct: number;
  /** Selling costs including commissions, as a fraction of the resale. */
  closingSellPct: number;
  /** The reserve added to the renovation for what photos cannot show. */
  reserve: number;
  /**
   * The itemised money of the deal (2026-11-30, lib/engine/money.ts), for a deal worked out with it. With it, the
   * rate, loan-to-cost, points, monthly holding and the two closing shares above are mirrors and count for nothing.
   */
  money?: MoneyTerms;
  /** What the house says about its costs. Not the person's to change: the server keeps the deal's own (lib/api/scenario.ts heldInputs). */
  house?: HouseMoney;
  /**
   * Whose numbers `money` are, as a whole: the person's saved ones ("mine"), the typical ones, or (absent) changed for
   * this one deal. A label for the screen and the export; it changes no number.
   */
  moneyFrom?: "mine" | "typical";
  /**
   * The months follow the renovation scope (lib/engine/advisor.ts scopeInputs): the analysis' own scope is held
   * `months` here (the analysis' months), and any other scope takes the months the person's numbers give its kind of
   * work, so interest and holding follow the plan. Set only by the Studio's screen while the person has not moved the
   * timeline themselves; never stored, and the server ignores it (it is sent the months already worked out).
   */
  follow?: { months: number };
}

/** The inputs that are plain numbers (everything but the itemised money, the house's facts and the months' rule). */
export type StudioNumber = Exclude<keyof StudioInputs, "money" | "house" | "follow" | "moneyFrom">;

/** The range each input may take: the sliders' and fields' bounds, and what the server accepts (lib/api/scenario.ts). */
export const STUDIO_BOUNDS: Record<StudioNumber, { min: number; max: number }> = {
  purchase: { min: 0, max: 50_000_000 },
  months: { min: 1, max: 36 },
  targetProfit: { min: 0, max: 10_000_000 },
  rate: { min: 0, max: 0.4 },
  ltc: { min: 0, max: 1 },
  points: { min: 0, max: 0.1 },
  monthlyHolding: { min: 0, max: 100_000 },
  closingBuyPct: { min: 0, max: 0.1 },
  closingSellPct: { min: 0, max: 0.15 },
  reserve: { min: 0, max: 1 },
};

export const STUDIO_KEYS = Object.keys(STUDIO_BOUNDS) as StudioNumber[];

/** Each input held inside its bounds; months a whole number. */
export function clampInputs(x: StudioInputs): StudioInputs {
  const out = { ...x };
  for (const k of STUDIO_KEYS) {
    const { min, max } = STUDIO_BOUNDS[k];
    const v = Number.isFinite(out[k]) ? out[k] : min;
    out[k] = Math.min(max, Math.max(min, v));
  }
  out.months = Math.round(out.months);
  if (out.money) out.money = clampMoney(out.money);
  else delete out.money;
  if (!out.money || (out.moneyFrom !== "mine" && out.moneyFrom !== "typical")) delete out.moneyFrom;
  return out;
}

/** Two sets of inputs that work out the same deal (to the cent, and to a ten-thousandth of a rate). */
export function sameInputs(a: StudioInputs, b: StudioInputs): boolean {
  return STUDIO_KEYS.every((k) => Math.abs(a[k] - b[k]) < (k === "purchase" || k === "targetProfit" || k === "monthlyHolding" ? 0.005 : 0.000_05)) && sameMoney(a.money, b.money);
}

/** A result's deal as Deal Studio can work it again, or why it cannot. */
export type StudioBase =
  | { editable: true; inputs: StudioInputs; rehab: number; resale: number }
  | { editable: false; why: "saved-before" | "numbers-differ" | "no-deal" };

/**
 * The inputs the result's own deal was worked out with, checked: worked again, they must give back its profit to the
 * dollar. Otherwise the Studio would open on numbers that are not the result's.
 */
export function studioBase(report: Report | null | undefined): StudioBase {
  const deal = report?.deal;
  if (!deal || !Number.isFinite(deal.arv) || !Number.isFinite(deal.profit) || !Number.isFinite(deal.purchasePrice)) return { editable: false, why: "no-deal" };
  const t = deal.terms;
  if (!t || !t.financing) return { editable: false, why: "saved-before" };
  // Itemised numbers of a version this one cannot read are shown as they were worked out, not read as another's.
  if (t.money && (t.money as { v?: unknown }).v !== 1) return { editable: false, why: "numbers-differ" };
  const inputs: StudioInputs = {
    purchase: deal.purchasePrice,
    months: t.holdingMonths,
    targetProfit: t.targetProfit,
    rate: t.financing.rate,
    ltc: t.financing.ltc,
    points: t.financing.points,
    monthlyHolding: t.monthlyHolding,
    closingBuyPct: t.closingBuyPct,
    closingSellPct: t.closingSellPct,
    reserve: t.hiddenRiskReserve,
    ...(t.money ? { money: clampMoney(t.money), ...(t.house ? { house: heldHouse(t.house) } : {}), ...(t.moneyFrom ? { moneyFrom: t.moneyFrom } : {}) } : {}),
  };
  if (!STUDIO_KEYS.every((k) => Number.isFinite(inputs[k])) || !Number.isFinite(t.rehab)) return { editable: false, why: "numbers-differ" };
  const again = evaluateDeal(deal.arv, dealInputs(t.rehab, inputs));
  if (Math.abs(again.profit - deal.profit) > 1 || Math.abs(again.maxAllowableOffer - deal.maxAllowableOffer) > 1) return { editable: false, why: "numbers-differ" };
  return { editable: true, inputs, rehab: t.rehab, resale: deal.arv };
}

/**
 * A deal's house facts as stored, its state and the state's figures held to their shape (lib/engine/states.ts
 * readStateCosts). Figures that do not read are dropped, and the deal then works out as one that kept none.
 */
export function heldHouse(h: HouseMoney): HouseMoney {
  const { state, stateCosts, ...rest } = h;
  const costs = readStateCosts(stateCosts);
  return { ...rest, ...(isStateCode(state) ? { state } : {}), ...(costs ? { stateCosts: costs } : {}) };
}

/** True when a house says its own state (its address, its record or its ZIP code did): then nothing about the person moves it. */
export const houseSaysState = (h: HouseMoney | undefined): boolean => !!h && (h.state !== undefined || h.washington !== undefined);

/**
 * A deal's house facts under a set of numbers. A house that says its own state keeps its facts as they are. One that
 * does not follows the state the person flips in: its state figures stay while that state is the same, and become that
 * state's, as the tables have them now, once the person has changed it ("Work it again with my current numbers" after
 * choosing a state in My numbers). Washington and "not told" need no figures: the numbers themselves say.
 */
export function houseUnder(money: MoneyTerms, house: HouseMoney | undefined): HouseMoney | undefined {
  if (houseSaysState(house)) return house;
  const usual = usualState(money);
  if ((house?.stateCosts?.code ?? null) === usual) return house;
  const { stateCosts: _was, ...rest } = house ?? {};
  void _was;
  const costs = usual && usual !== "WA" ? stateCostsFor(usual, "mine") : undefined;
  if (!house && !costs) return undefined;
  return { ...rest, ...(costs ? { stateCosts: costs } : {}) };
}

/** The engine's own inputs from the Studio's. `rehab` is the base renovation, before the reserve. */
export function dealInputs(rehab: number, x: StudioInputs): DealInputs {
  return {
    askingPrice: x.purchase,
    rehab,
    hiddenRiskReserve: x.reserve,
    holdingMonths: x.months,
    monthlyHolding: x.monthlyHolding,
    financing: { rate: x.rate, ltc: x.ltc, points: x.points },
    closingBuyPct: x.closingBuyPct,
    closingSellPct: x.closingSellPct,
    targetProfit: x.targetProfit,
    ...(x.money ? { money: x.money, ...(x.house ? { house: x.house } : {}), ...(x.moneyFrom ? { moneyFrom: x.moneyFrom } : {}) } : {}),
  };
}

/**
 * What a report itself says about its house's costs, for a deal that kept none: its state (from its zip code), what
 * the state changes in the money as RenoFlip has it now (lib/engine/states.ts), and the day it was analysed.
 */
export function houseOfReport(report: Pick<Report, "subject" | "asOf">): HouseMoney {
  const washington = washingtonOf(report.subject?.submarket);
  const state = stateOf(report.subject?.submarket);
  const costs = state ? stateCostsFor(state, "house") : undefined;
  return { ...(washington === undefined ? {} : { washington }), ...(state ? { state } : {}), ...(costs ? { stateCosts: costs } : {}), asOf: report.asOf };
}

/**
 * A deal taken over to a person's current numbers ("Work it again with my current numbers"): the price and the
 * timeline stay; the reserve and the target become the person's; the house's facts are the deal's own.
 */
export function withMoney(x: StudioInputs, money: MoneyTerms, house?: HouseMoney, from: "mine" | "typical" = "mine"): StudioInputs {
  // A house that does not say its state follows the state these numbers flip in (houseUnder).
  const h = houseUnder(money, x.house ?? house);
  return clampInputs({ ...x, reserve: money.reserve, targetProfit: money.target.dollars, money, moneyFrom: from, ...(h ? { house: h } : {}) });
}

/** Whose a deal's itemised numbers are, from its terms or inputs: "mine", "typical", "deal" (changed for this deal), or null (none: the six rough numbers). */
/**
 * What the timeline says under the months when the rule chose them: the kind of work, what it costs a square foot,
 * and whose months they are. The person's ("Your months for that kind of work, from My numbers") when the numbers on
 * screen are theirs, or were the analysis' and were changed here, even where they equal RenoFlip's; RenoFlip's
 * starting guess only with the typical numbers. The cost a square foot is at typical prices unless the renovation was
 * typed (MonthsRule.typed): then it is the one entered.
 * `now`: whose the numbers on screen are (moneyWhose). `analysed`: whose the analysis used (DealTerms.moneyFrom).
 */
export function monthsRuleWords(rule: MonthsRule, months: number, now: "mine" | "typical" | "deal" | null, analysed: "mine" | "typical" | undefined): { text: string; theirs: boolean } {
  const theirs = now === "mine" || (now === "deal" && analysed === "mine");
  const perSqft = rule.perSqft === null || !Number.isFinite(rule.perSqft) ? null : `$${Math.round(rule.perSqft).toLocaleString("en-US")}`;
  const per = perSqft === null ? "" : rule.typed ? ` (the renovation as entered, about ${perSqft} a square foot)` : ` (about ${perSqft} a square foot at typical prices)`;
  const whose = theirs ? "Your months for that kind of work, from My numbers" : "RenoFlip's starting guess, not a measured figure";
  return { text: `${months} month${months === 1 ? "" : "s"}: ${SCOPE_WORDS[rule.weight]}, by what the work costs${per}. ${whose}; change it here or in My numbers.`, theirs };
}

export function moneyWhose(x: { money?: MoneyTerms; moneyFrom?: "mine" | "typical" } | undefined): "mine" | "typical" | "deal" | null {
  if (!x?.money) return null;
  return x.moneyFrom ?? "deal";
}

export interface LiveNumbers {
  /** The deal at these inputs, on the result's own resale value. */
  deal: DealResult;
  /** Profit ÷ the resale value. Null when there is no resale value to divide by. */
  margin: number | null;
  /** Profit ÷ the total project cost (a different figure from the margin). */
  roiOnCost: number | null;
  /** Profit ÷ the cash put in (DealResult.roi). Null when no cash goes in. */
  roiOnCash: number | null;
  /** The cash the project needs from the buyer: every cost paid before the sale, less what the lender funds. */
  cashNeeded: number;
  /** One month more than planned: the profit then, and what the month costs. */
  oneMoreMonth: { profit: number; cost: number };
  /** The downside (resale 10% lower, the work 20% higher) with one more month on top. */
  downsideWithMonth: number;
  /**
   * The cash each other view of the deal needs (the audit of 2026-12-02, RF-04: "Cash needed" stayed the plan's while
   * the downside's work was 20% higher). On the downside the loan was sized on the work expected, so what the work
   * runs over is the buyer's own cash; one month longer is a month more of holding costs and interest out of pocket.
   */
  cashOnDownside: number;
  cashWithMonth: number;
}

const ratio = (a: number, b: number) => (b > 0 && Number.isFinite(a) ? a / b : null);

/** True when the price is the analysed one (within half a dollar): only then is it called the asking price. */
export const isAskingPrice = (price: number, asking: number | undefined) => asking === undefined || Math.abs(price - asking) < 0.5;

/**
 * The deal at the given inputs, on the given resale value, with the figures the Studio shows beside it. `asking`: the
 * analysed price; a different price is called "your price" in the deciding sentence, never the asking price.
 */
export function liveNumbers(rehab: number, resale: number, x: StudioInputs, asking?: number): LiveNumbers {
  const d = dealInputs(rehab, x);
  const deal = evaluateDeal(resale, d, { price: isAskingPrice(x.purchase, asking) ? "Asking" : "Your price" });
  const cashNeeded = deal.lines ? deal.lines.cashNeeded : deal.totalCost - deal.closingSell - x.ltc * (x.purchase + deal.rehabWithReserve);
  const longer = { ...d, holdingMonths: x.months + 1 };
  const monthCosts = costsAt(x.purchase, resale, deal.rehabWithReserve, longer);
  const month = monthCosts.profit;
  // The downside: the loan was sized on the resale and the renovation expected (deal.ts).
  const downsideWithMonth = costsAt(x.purchase, resale * 0.9, deal.rehabWithReserve * 1.2, longer, { resale, rehab: deal.rehabWithReserve }).profit;
  // The cash of a stressed deal: every cost paid before the sale, less its loan. With itemised terms the loan is the one
  // sized on the plan (what the work runs over is cash). On the six rough terms a loan is a share of the price and the
  // work whatever they are, and its cost was worked out so: the same loan is taken off here (the review of 2026-12-02).
  const cashOf = (c: ReturnType<typeof costsAt>) => (c.lines ? c.lines.cashNeeded : c.total - c.closingSell - x.ltc * (x.purchase + c.rehab));
  const cashOnDownside = cashOf(costsAt(x.purchase, resale * 0.9, deal.rehabWithReserve * 1.2, d, { resale, rehab: deal.rehabWithReserve }));
  return {
    deal,
    margin: ratio(deal.profit, resale),
    roiOnCost: ratio(deal.profit, deal.totalCost),
    roiOnCash: Number.isFinite(deal.roi) ? deal.roi : null,
    cashNeeded,
    oneMoreMonth: { profit: month, cost: deal.profit - month },
    downsideWithMonth,
    cashOnDownside,
    cashWithMonth: cashOf(monthCosts),
  };
}

/**
 * The result with the live deal in place of the analysed one. What the resale value is (after the plan or fully
 * renovated) is carried over, and so is whether it is the low end of the range (weak comparable sales). On real sold
 * prices the same gate as the server's applies (lib/engine/gate.ts): where the comparable sales are weak a live deal
 * whose numbers work says CHECK THE COMPS, never GO; on the person's own resale value it says WORKS. A demo keeps its
 * verdict and its DEMO mark, except that no GO rests on a resale the person typed above the fully renovated value, on
 * demo numbers either.
 */
export function liveReport(report: Report, live: DealResult, opts: { demo: boolean; scope?: ScopeNotes }): Report {
  // A scope changed in the advisor says where its resale comes from and what it leaves below par; else the analysis'.
  const s = opts.scope;
  const lowEnd = report.deal.lowEnd ?? report.deal.careful?.low;
  const atLow = typeof lowEnd === "number" && Math.abs(live.arv - lowEnd) < 0.5;
  const deal: DealResult = {
    ...live,
    resaleBasis: report.deal.resaleBasis,
    fullyRenovated: report.deal.fullyRenovated,
    belowPar: s ? s.belowPar : report.deal.belowPar,
    ...(s?.resaleChoice ? { resaleChoice: s.resaleChoice } : {}),
    ...(s && s.resaleEstimated !== undefined ? { resaleEstimated: s.resaleEstimated } : {}),
    ...(s?.costsBelowTypical?.length ? { costsBelowTypical: s.costsBelowTypical } : {}),
    // Weak comparable sales: the low end of the range stays with the deal, and the deal says it is worked from it
    // while its resale IS that low end: the analysis' own careful one, or a scope's estimate held there (a resale the
    // person typed, or an estimate under the low end, is no longer "the low end").
    ...(typeof lowEnd === "number" ? { lowEnd } : {}),
    ...(atLow && s?.cappedFrom !== undefined ? { careful: { low: lowEnd!, middle: s.cappedFrom, high: report.arv.high } } : atLow && report.deal.careful && !s?.resaleChoice ? { careful: report.deal.careful } : {}),
  };
  const next: Report = { ...report, deal };
  if (deal.verdict !== "GO") return next;
  const price = isAskingPrice(live.purchasePrice, report.deal.purchasePrice) ? "asking" : "your price";
  if (deal.resaleBasis === "own") return worksByOwnResale(next, price);
  const typedAbove: GateReason[] = deal.resaleChoice === "mine" && typeof deal.fullyRenovated === "number" && deal.arv > deal.fullyRenovated + 0.5 ? [resaleAboveFullReason(deal.arv, deal.fullyRenovated)] : [];
  // What the stored deal says that no number worked here changes keeps being said while it is worked on: saved before
  // 28 November (lib/engine/gate.ts regated), weak comparable sales, or ones not confirmed when it was saved (lib/
  // deals.ts reportToStore). Each reason once: the gate's own, as it reads the result now, first.
  const kept = (report.deal.withheld ?? []).filter((r) => r?.code === "SAVED_BEFORE" || r?.code === "LOW_CONFIDENCE" || r?.code === "NOT_SEALED");
  // A demo keeps its verdict, except where no photos were read (Report.noPhotos): that is never a GO, on demo numbers too.
  const reasons = opts.demo ? [...photoReasons(next), ...typedAbove] : [...gateReasons(next), ...typedAbove, ...kept].filter((r, i, all) => all.findIndex((o) => o.code === r.code) === i);
  return withReasons(next, reasons, price);
}

/** What a scope changed in the advisor says about the deal (lib/engine/advisor.ts scopeNotes). */
export interface ScopeNotes {
  resaleChoice?: DealResult["resaleChoice"];
  belowPar?: DealResult["belowPar"];
  resaleEstimated?: boolean;
  costsBelowTypical?: DealResult["costsBelowTypical"];
  /** Weak comparable sales: the scope's estimate before it was held at the low end of the resale range. */
  cappedFrom?: number;
}
