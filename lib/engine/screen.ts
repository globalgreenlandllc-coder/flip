import { estimateArv } from "./arv";
import { carefulResale, weakComps } from "./confidence";
import { evaluateDeal } from "./deal";
import { HEAT_RANK, heatOf, heatShown, type Heat } from "./heat";
import { rehabFromCondition } from "./rehab";
import type { CompCriteria, Condition, Confidence, DealInputs, LowReason, MarketConfig, PropertyFacts, Sale } from "./types";

/**
 * A first look at a home for sale, before anyone has seen its photos: what
 * homes like it have sold for around it, what a repair of the chosen size
 * would cost, and what is left at the asking price after every cost of the
 * deal. It is the full analysis's own valuation and deal math, with one
 * thing guessed instead of read: the repair. That guess is the person's own
 * (how much work they expect), never the house's, so a home that needs far
 * more than they expect looks better here than it is.
 *
 * Nothing here is a verdict. A screen says which homes are worth a closer
 * look ("hot": the target profit is reached at the asking price, on solid
 * comparable sales), which reach it only on weak ones ("check": check the
 * comps), which could work at a lower offer ("warm"), and which do not
 * ("cold").
 *
 * What each word means, and why a home is never hot on weak comparable
 * sales: lib/engine/heat.ts.
 */

export { HEATS, HEAT_RANK, heatOf, heatShown, screenLowWords } from "./heat";
export type { Heat } from "./heat";

export type RepairLevel = "light" | "medium" | "heavy";
export const REPAIR_LEVELS: RepairLevel[] = ["light", "medium", "heavy"];

/** The repair a level stands for: the price list's jobs for a house in that condition (prices.ts REPAIR_RECIPES, put into MarketConfig.rehabPerSqft per house by the finder). */
export const REPAIR_CONDITION: Record<RepairLevel, Condition> = { light: "average", medium: "dated", heavy: "distressed" };

export interface ScreenInput {
  /** The home, its condition set from the repair level (REPAIR_CONDITION). */
  subject: PropertyFacts;
  askingPrice: number;
  sales: Sale[];
  asOf: string;
  config: MarketConfig;
  tiers: CompCriteria[];
  /** The deal's terms, the target profit among them. */
  terms: Omit<DealInputs, "askingPrice" | "rehab">;
  /** Give the sales the value was drawn from (a closer look lists them; a first look of a whole area does not). */
  withComps?: boolean;
  /** The person's crew against typical prices (My numbers): 0.15 = the repair costs them 15% less. */
  crew?: number;
}

/** A sale a value was drawn from, as it is listed. */
export interface ScreenComp {
  address: string | null;
  price: number;
  saleDate: string;
  distanceMiles: number;
  /** Its price adjusted to this home (size, rooms, lot, age). */
  adjustedPrice: number;
}

export interface ScreenResult {
  heat: Heat;
  /**
   * What homes like it sold for around it (the comps, in whatever shape they sold): null when there are none.
   * `spreadPct`: how far apart their prices lie (lib/engine/arv.ts), for the reason a value is weak; absent on a screen
   * kept before 2026-11-30.
   */
  arv: { point: number; low: number; high: number; confidence: Confidence; lowBecause: LowReason[]; comps: number; radiusMiles: number; months: number; spreadPct?: number } | null;
  /** The repair the level stands for, before the hidden-risk reserve. */
  rehab: { low: number; likely: number; high: number };
  /** At the asking price, after every cost of the deal. Null with no comps. */
  profit: number | null;
  /** The same with the value 10% lower and the repair 20% higher. */
  worstCaseProfit: number | null;
  /** The most that can be paid and still make the target profit. */
  maxOffer: number | null;
  /** The profit the home was held to: the search's target, or the greater share of the resale a person's numbers ask for. Absent on a screen kept before 2026-11-30. */
  target?: number;
  /**
   * The comparable sales are weak (Low confidence), so the profit and the offer are worked from the low end of the
   * range (`arv.low`), not from `arv.point`: the same rule as the full analysis (lib/engine/confidence.ts).
   */
  careful?: boolean;
  /** The sales the value was drawn from, when asked for (withComps). */
  comps?: ScreenComp[];
}

export function screenListing(input: ScreenInput): ScreenResult {
  const { subject, askingPrice, sales, asOf, config, tiers, terms } = input;
  const typical = rehabFromCondition(subject.condition, subject.sqft, config);
  // The crew moves the labor share of the repair (config.rehabLabor, from the price list), the whole of it where none is known.
  const crew = typeof input.crew === "number" && Number.isFinite(input.crew) ? 1 - input.crew * (config.rehabLabor?.[subject.condition] ?? 1) : 1;
  const rehab = crew === 1 ? typical : { low: typical.low * crew, likely: typical.likely * crew, high: typical.high * crew };
  const arv = estimateArv(subject, sales, asOf, config, { tiers });
  if (!Number.isFinite(arv.point)) return { heat: "unknown", arv: null, rehab, profit: null, worstCaseProfit: null, maxOffer: null };

  // Weak comparable sales: the first look is worked from the low end of the range too, so a home is never hot on the
  // middle of a range nobody should lean on.
  const low = carefulResale(arv, arv.point);
  const deal = evaluateDeal(low ?? arv.point, { ...terms, askingPrice, rehab: rehab.likely });
  // The target the deal itself was held to (with a person's numbers it may be a share of the resale). On weak comparable
  // sales a home that reaches it is "check", never "hot": the gate's rule (confidence.ts weakComps).
  const heat: Heat = heatOf(deal.profit, deal.targetProfit ?? terms.targetProfit, weakComps(arv));
  return {
    heat,
    arv: {
      point: arv.point,
      low: arv.low,
      high: arv.high,
      confidence: arv.confidence,
      lowBecause: arv.lowBecause,
      comps: arv.comps.length,
      radiusMiles: arv.criteriaUsed.radiusMiles,
      months: arv.criteriaUsed.months,
      spreadPct: arv.spreadPct,
    },
    rehab,
    profit: deal.profit,
    worstCaseProfit: deal.worstCaseProfit,
    maxOffer: deal.maxAllowableOffer,
    target: deal.targetProfit ?? terms.targetProfit,
    ...(low !== null ? { careful: true } : {}),
    ...(input.withComps
      ? { comps: arv.comps.map((c) => ({ address: c.sale.address ?? null, price: c.sale.price, saleDate: c.sale.saleDate, distanceMiles: Math.round(c.distanceMiles * 100) / 100, adjustedPrice: Math.round(c.adjustedPrice) })) }
      : {}),
  };
}

/** Hot first, then the ones to check the comps of, warm, cold and unknown; within each, the most profit at the asking price first. */
export function byPromise<T extends { screen: ScreenResult }>(a: T, b: T): number {
  return HEAT_RANK[heatShown(a.screen)] - HEAT_RANK[heatShown(b.screen)] || (b.screen.profit ?? -Infinity) - (a.screen.profit ?? -Infinity);
}
