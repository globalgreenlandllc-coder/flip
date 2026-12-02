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
import { TYPICAL_FOR_EVERYONE, TYPICAL_MONEY, clampMoney, monthsFor, monthsRuleFor, standingMoney, termsFromMoney, usualState, washingtonOf, type HouseMoney, type MoneyTerms, type ScopeWeight } from "@/lib/engine/money";
import type { DealOverrides } from "@/lib/api/inputs";
import { mergeDeal } from "@/lib/api/inputs";
import { stateCostsFor, stateOf } from "@/lib/engine/states";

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
    // Version 1 is the only one there is. A document of another version is not read as if it were one: it is left
    // alone (and said in the log), and the typical numbers stand in until it can be read.
    const v = (raw as { v?: unknown }).v;
    if (v !== 1) {
      console.error("[numbers] a stored document of an unknown version was not read", typeof v === "number" ? v : typeof v);
      return TYPICAL_NUMBERS;
    }
    return { money: standingMoney(clampMoney(raw)), saved: true };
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
  /**
   * Where the house is, as each source writes it, best first: its address, its record's address, its zip code. The
   * first that says for certain whether it is in Washington decides (money.ts washingtonOf); none that does, and the
   * person's own setting decides.
   */
  places?: (string | null | undefined)[];
  /** The day of the analysis (YYYY-MM-DD). */
  asOf?: string;
  /** The year's property tax and its year: from the county record, or as the listing states it (taxSource). */
  taxAnnual?: number | null;
  taxYear?: number | null;
  taxSource?: "record" | "listing";
  /** HOA dues a month, when the listing states them. */
  hoaMonthly?: number | null;
}

/**
 * What a house says about its costs, in the shape a deal keeps: its state and what the state changes in the money
 * (lib/engine/states.ts, kept with the deal), its tax and its HOA dues. `usualState`: where the person flips, used for
 * the state's figures when the house does not say where it is.
 */
export function houseMoney(facts: HouseFacts, usualState?: string | null): HouseMoney {
  const places = facts.places ?? [];
  const state = stateOf(...places);
  // Washington or not: by the house's state where it is known, so the two never disagree; else as its places say.
  const washington = state !== undefined ? state === "WA" : washingtonOf(...places);
  const costs = state ? stateCostsFor(state, "house") : washington === undefined ? stateCostsFor(usualState, "mine") : undefined;
  return {
    ...(washington === undefined ? {} : { washington }),
    ...(state ? { state } : {}),
    ...(costs ? { stateCosts: costs } : {}),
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
export function dealTermsFor(person: PersonNumbers, opts: { rehab: number; sqft: number | null | undefined; house: HouseFacts; overrides?: DealOverrides; weight?: ScopeWeight; rehabTyped?: boolean }): DealTermsFor {
  const o = opts.overrides ?? {};
  if (sentRoughTerms(o) || !usesMoney(person)) {
    const { askingPrice: _a, rehab: _r, ...rest } = mergeDeal(DEFAULT_DEAL_TERMS, o) as DealTermsFor & { askingPrice?: number; rehab?: number };
    void _a;
    void _r;
    return rest;
  }
  // The months: the caller's, else the person's for the kind of work (the deal finder's repair level, else the
  // renovation's typical cost a square foot, which the result then says).
  const rule = o.holdingMonths === undefined && !opts.weight ? monthsRuleFor(person.money, opts.rehab, opts.sqft, opts.rehabTyped === true) : null;
  const months = o.holdingMonths ?? (opts.weight ? monthsFor(person.money, opts.weight) : rule!.months);
  const base = termsFromMoney(person.money, { months, house: houseMoney(opts.house, usualState(person.money)), from: person.saved ? "mine" : "typical", ...(rule ? { monthsRule: rule.rule } : {}) });
  return {
    ...base,
    ...(o.hiddenRiskReserve !== undefined ? { hiddenRiskReserve: o.hiddenRiskReserve } : {}),
    ...(o.targetProfit !== undefined ? { targetProfit: o.targetProfit } : {}),
  };
}

/** The crew's share off a typical price, for a person whose deals use their numbers: 0 otherwise. */
export const crewOf = (person: PersonNumbers, overrides?: DealOverrides): number => (usesMoney(person) && !sentRoughTerms(overrides ?? {}) ? person.money.crew : 0);
