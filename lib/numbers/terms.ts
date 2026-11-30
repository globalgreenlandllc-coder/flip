/**
 * The terms a new deal is worked out with: the person's own numbers ("My numbers"), or the typical ones, with what
 * the house itself says (its state, its tax from the county record, its HOA dues) and the months that fit the size of
 * the work. Pure: the database is lib/numbers/store.ts.
 *
 * A caller of the API who sends the old rough terms (a rate, a loan-to-cost, a closing percentage, a monthly holding
 * cost) is answered with the old model, exactly as before: those numbers have no place in the itemised one.
 */
import type { DealInputs } from "@/lib/engine/types";
import { DEFAULT_DEAL_TERMS } from "@/lib/engine/defaults";
import { TYPICAL_FOR_EVERYONE, TYPICAL_MONEY, clampMoney, isWashingtonZip, monthsFor, scopeWeight, termsFromMoney, type HouseMoney, type MoneyTerms, type ScopeWeight } from "@/lib/engine/money";
import type { DealOverrides } from "@/lib/api/inputs";
import { mergeDeal } from "@/lib/api/inputs";

/** A person's numbers as the app holds them: theirs when they saved any, else the typical ones. */
export interface PersonNumbers {
  money: MoneyTerms;
  saved: boolean;
}

export const TYPICAL_NUMBERS: PersonNumbers = { money: TYPICAL_MONEY, saved: false };

/** A stored document read as a person's numbers. Anything unreadable is the typical numbers, not an error. */
export function personFromStored(data: string | null | undefined): PersonNumbers {
  if (!data) return TYPICAL_NUMBERS;
  try {
    const raw = JSON.parse(data) as unknown;
    if (!raw || typeof raw !== "object") return TYPICAL_NUMBERS;
    return { money: clampMoney(raw), saved: true };
  } catch {
    return TYPICAL_NUMBERS;
  }
}

export type DealTermsFor = Omit<DealInputs, "askingPrice" | "rehab">;

/** True when a caller sent any of the old rough terms: then the old model answers. */
export function sentRoughTerms(o: DealOverrides): boolean {
  return o.financing !== undefined || o.closingBuyPct !== undefined || o.closingSellPct !== undefined || o.monthlyHolding !== undefined;
}

/** True when a person's deals are worked out from itemised numbers: they saved their own, or the typical ones are for everyone. */
export const usesMoney = (person: PersonNumbers): boolean => person.saved || TYPICAL_FOR_EVERYONE;

export interface HouseFacts {
  /** The house's zip code or an address that ends in one. */
  zip?: string | null;
  /** The day of the analysis (YYYY-MM-DD). */
  asOf?: string;
  /** The year's property tax and its year: from the county record, or as the listing states it (taxSource). */
  taxAnnual?: number | null;
  taxYear?: number | null;
  taxSource?: "record" | "listing";
  /** HOA dues a month, when the listing states them. */
  hoaMonthly?: number | null;
}

/** What a house says about its costs, in the shape a deal keeps. */
export function houseMoney(facts: HouseFacts): HouseMoney {
  const washington = isWashingtonZip(facts.zip);
  return {
    ...(washington === undefined ? {} : { washington }),
    ...(facts.asOf ? { asOf: facts.asOf } : {}),
    ...(typeof facts.taxAnnual === "number" && facts.taxAnnual > 0 ? { taxAnnual: facts.taxAnnual, ...(typeof facts.taxYear === "number" ? { taxYear: facts.taxYear } : {}), ...(facts.taxSource === "listing" ? { taxSource: "listing" as const } : {}) } : {}),
    ...(typeof facts.hoaMonthly === "number" && facts.hoaMonthly >= 0 ? { hoaMonthly: facts.hoaMonthly } : {}),
  };
}

/**
 * The terms for a deal. `weight`: how heavy the work is, when the caller knows (the deal finder's repair level);
 * otherwise it is read off the renovation's cost a square foot. The caller's own hold, reserve and target, when sent,
 * stand over the person's.
 */
export function dealTermsFor(person: PersonNumbers, opts: { rehab: number; sqft: number | null | undefined; house: HouseFacts; overrides?: DealOverrides; weight?: ScopeWeight }): DealTermsFor {
  const o = opts.overrides ?? {};
  if (sentRoughTerms(o) || !usesMoney(person)) {
    const { askingPrice: _a, rehab: _r, ...rest } = mergeDeal(DEFAULT_DEAL_TERMS, o) as DealTermsFor & { askingPrice?: number; rehab?: number };
    void _a;
    void _r;
    return rest;
  }
  const weight = opts.weight ?? scopeWeight(opts.rehab, opts.sqft);
  const base = termsFromMoney(person.money, { months: o.holdingMonths ?? monthsFor(person.money, weight), house: houseMoney(opts.house), from: person.saved ? "mine" : "typical" });
  return {
    ...base,
    ...(o.hiddenRiskReserve !== undefined ? { hiddenRiskReserve: o.hiddenRiskReserve } : {}),
    ...(o.targetProfit !== undefined ? { targetProfit: o.targetProfit } : {}),
  };
}

/** The crew's share off a typical price, for a person whose deals use their numbers: 0 otherwise. */
export const crewOf = (person: PersonNumbers, overrides?: DealOverrides): number => (usesMoney(person) && !sentRoughTerms(overrides ?? {}) ? person.money.crew : 0);
