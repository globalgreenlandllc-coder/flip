import type { HouseMoney, MoneyLines, MoneyTerms, MonthsRule } from "./money";
/**
 * Core domain types for the flip evaluation engine.
 * The engine is pure: no I/O, no framework imports. Everything here is
 * serializable so it can travel over the API unchanged.
 */

export type Condition = "distressed" | "dated" | "average" | "updated" | "renovated";

export interface PropertyFacts {
  id: string;
  lat: number;
  lng: number;
  /** Neighborhood / zip / tract key used for the ceiling calculation. */
  submarket: string;
  sqft: number;
  /**
   * The five below are null when they are not known. A real property record
   * does not always say them (RentCast seldom gives a garage's size), and a
   * fact that is not known is never adjusted for and never shown as a number.
   */
  lotSqft: number | null;
  beds: number | null;
  baths: number | null;
  yearBuilt: number | null;
  /** Garage spaces. */
  garage: number | null;
  condition: Condition;
}

/**
 * A sold home. Its condition is "unknown" when the source is a public record:
 * that says what a house sold for and when, not what shape it was in.
 */
export type SaleCondition = Condition | "unknown";

export interface Sale extends Omit<PropertyFacts, "condition"> {
  condition: SaleCondition;
  price: number;
  /** ISO date (YYYY-MM-DD). */
  saleDate: string;
  /** Its street address, when the source gives one: a real sale is one the reader can look up. */
  address?: string;
}

/**
 * Marginal adjustment rates for one metro or submarket. These are the
 * appraiser's "paired sales" values: what one extra unit is worth at the
 * margin, NOT the average price per unit. Fit them by regression on solds.
 */
export interface MarketConfig {
  pricePerSqftLiving: number;
  /** Value of one more square foot of lot, for the part of a lot that counts in full (see lotTaper). */
  pricePerSqftLot: number;
  /**
   * How much of a lot counts. Land is not worth the same by the foot at every
   * size: the first quarter acre of a house lot is what buyers pay for, the
   * rest of an acre much less, and acreage beyond that hardly at all. So the
   * first `fullUpTo` square feet count in full, the next up to `partUpTo` at
   * `partShare`, and everything beyond at `restShare`.
   */
  lotTaper: { fullUpTo: number; partUpTo: number; partShare: number; restShare: number };
  perBed: number;
  perBath: number;
  perGarage: number;
  /** Dollar value of being one year newer. */
  perYearAge: number;
  /** Value of each condition tier as a fraction of price, relative to "average". */
  conditionSteps: Record<Condition, number>;
  /** Monthly appreciation used to time-adjust older sales, e.g. 0.004. */
  monthlyAppreciation: number;
  /** Comps whose gross adjustment exceeds this fraction are discarded. */
  grossAdjustmentCap: number;
  /**
   * A sale whose price per square foot is below the first or above the second
   * multiple of the median of all the sales given is left out: a transfer
   * inside a family for a token sum, a deed that covers several lots.
   * [low, high]. Wide enough that a street which really sells for half of
   * what its surroundings do, or twice, keeps its own sales.
   */
  outlierBand: [number, number];
  /**
   * A sale dated in the year its house was built, at under this share of the
   * usual price per square foot, is taken for the sale of the lot the house
   * was then built on: the record shows the builder's purchase until the
   * finished house sells and that sale is recorded. Null: no such rule (the
   * demo's sales are all of finished houses).
   */
  lotSaleBelow: number | null;
  minComps: number;
  maxComps: number;
  /** Rehab $/sqft by starting condition: [low, likely, high]. */
  rehabPerSqft: Record<Condition, [number, number, number]>;
  /**
   * The share of each condition's repair that is labor (2026-11-30: the price list's jobs, each job's labor share weighted
   * by its price; prices.ts rehabLaborFor): what a crew's prices move (DealInputs.crew), on the labor only, as on every
   * plan line. Absent (a repair not priced from the list): the crew moves the whole repair, as it did before the list.
   */
  rehabLabor?: Partial<Record<Condition, number>>;
}

export interface CompCriteria {
  radiusMiles: number;
  months: number;
  /** Allowed +/- fraction of subject sqft. */
  sqftTolerance: number;
}

export interface Adjustment {
  factor: string;
  amount: number;
}

export interface CompResult {
  sale: Sale;
  distanceMiles: number;
  monthsAgo: number;
  timeAdjustedPrice: number;
  adjustments: Adjustment[];
  /** What could not be compared because the subject or the sale does not say it: "garage", "condition". */
  notCompared: string[];
  netAdjustment: number;
  grossAdjustmentPct: number;
  adjustedPrice: number;
  weight: number;
}

/**
 * How solid a resale value is, from its comparable sales (lib/engine/arv.ts confidenceFor). "own": there are no
 * comparable sales, the value is the one the person entered (lib/engine/own-resale.ts): no level is claimed for it.
 */
export type Confidence = "HIGH" | "MEDIUM" | "LOW" | "own";

export interface CeilingResult {
  /** 90th percentile $/sqft among the sales in the submarket that the ceiling is drawn from. */
  pricePerSqft: number;
  /** Ceiling expressed for the subject's square footage. */
  value: number;
  sampleSize: number;
  /**
   * What it is drawn from: sales known to be renovated, or, where the sales
   * do not say their condition, all of them (the top tenth of every sale is
   * where the renovated ones are).
   */
  basis: "renovated" | "all";
}

export interface ArvEstimate {
  /** Comp-based value before the ceiling is applied. */
  compBased: number;
  /** Final value after min(compBased, ceiling). */
  point: number;
  low: number;
  high: number;
  spreadPct: number;
  confidence: Confidence;
  comps: CompResult[];
  criteriaUsed: CompCriteria;
  ceiling: CeilingResult | null;
  cappedByCeiling: boolean;
  /**
   * A ceiling drawn from all the sales given in the house's zip code that the comps themselves sold
   * above. The sales nearest the house are better evidence of its block than the rest are, so such a
   * ceiling is set aside (`ceiling` is null) and kept here only to be said.
   */
  ceilingSetAside?: CeilingResult;
  /** Sales that fit the search and were left out all the same, and why. */
  leftOut: { outliers: number; overAdjusted: number; lotSales: number };
  /** False when the comps do not say what condition they sold in, so none was adjusted for it. */
  conditionKnown: boolean;
  /** Why the confidence is LOW: each reason that holds. Empty when it is not LOW. */
  lowBecause: LowReason[];
  /**
   * On a SAVED result only (lib/engine/gate.ts confirmedToStore): its comparable sales could not be confirmed when it
   * was saved. "seal": the analysis' seal on it did not check out for the person (lib/api/result-seal.ts); "comps": it
   * did, but the sales are not solid by their own figures. Such a deal is never a GO, worked again or not (gateReasons).
   */
  unconfirmed?: "seal" | "comps";
}

/** Why a value is low-confidence: fewer than five comps ("few"), comps whose prices lie far apart ("apart"), or comps that had to be looked for far away or long ago ("wide"). */
export type LowReason = "few" | "apart" | "wide";

export interface Financing {
  /** Annual interest rate, e.g. 0.11. */
  rate: number;
  /** Loan-to-cost: fraction of (purchase + rehab) financed. */
  ltc: number;
  /** Origination points as a fraction, e.g. 0.02. */
  points: number;
}

export interface DealInputs {
  askingPrice: number;
  /** Base rehab before the hidden-risk reserve is applied. */
  rehab: number;
  /** Fraction added to rehab for what photos cannot show. Default 0.12. */
  hiddenRiskReserve: number;
  holdingMonths: number;
  /** Taxes, insurance, utilities per month. */
  monthlyHolding: number;
  financing: Financing;
  /** Buy-side closing as fraction of purchase price. */
  closingBuyPct: number;
  /** Sell-side closing incl. commissions as fraction of ARV. */
  closingSellPct: number;
  targetProfit: number;
  /**
   * The itemised money of the deal (2026-11-30, lib/engine/money.ts): how it is paid for, the lender's terms, and
   * each buying, holding and selling cost as a line of its own. With it, the deal is worked out from these lines, and
   * of the numbers above only the hold, the reserve and the target (its dollars) still count; the rest are kept as
   * rough mirrors. Absent: a deal worked out with the six numbers above, as every deal was before.
   */
  money?: MoneyTerms;
  /** What the house itself says about its costs (its state, its tax from the record, HOA dues, the closing day). */
  house?: HouseMoney;
  /**
   * Whose numbers `money` are: the person's own saved ones, or the typical ones. Absent with `money`: changed for this
   * one deal in Deal Studio, after it was worked out with one or the other.
   */
  moneyFrom?: "mine" | "typical";
  /** Where `holdingMonths` came from, when it came from the rule (how heavy the work is) and not from the person. */
  monthsRule?: MonthsRule;
  /**
   * The person's crew against typical prices that `rehab` already carries (0.15 = 15% cheaper). Kept so the
   * renovation advisor opens on the same costs (lib/engine/advisor.ts). Absent or 0: typical prices.
   */
  crew?: number;
}

/**
 * The terms a deal was worked out with: everything but the price (DealResult.purchasePrice). `rehab` is the base
 * renovation before the reserve. Kept on the deal (DealResult.terms) so the browser can work the same deal again live
 * (lib/engine/studio.ts) without asking the server.
 */
export type DealTerms = Omit<DealInputs, "askingPrice">;

/**
 * GO, TIGHT and PASS are the deal math's own. The other three stand where the math says GO and something about the
 * resale it is worked on has to be said with it (lib/engine/gate.ts, 2026-11-30):
 *
 *   CHECK THE COMPS  the comparable sales are weak (Low confidence): the deal is worked from the low end of the resale
 *                    range, and even so the numbers work. Amber, like TIGHT.
 *   WORKS            no sold prices could be had for the house, and the numbers work on the resale value the person
 *                    entered ("Works by your resale value"): never a bare GO, nothing checked their number.
 *   CHECK FIRST      Deal Studio: a resale the person typed above the house's fully renovated value. (Until 2026-11-30
 *                    also every GO on real sold prices, the estimate not being accuracy-tested: deals saved then keep it.)
 */
export type Verdict = "GO" | "TIGHT" | "PASS" | "CHECK THE COMPS" | "WORKS" | "CHECK FIRST";

/** A line of a Deal Studio scope priced below the typical range for its work (the person's cost or crew discount). */
export interface CostBelowTypical {
  key: string;
  label: string;
  /** The cost the deal uses for the line. */
  cost: number;
  low: number;
  high: number;
  /** True when the person typed it; false when the crew discount took it there. */
  typed: boolean;
  /**
   * Flagged because the person's own count is under half the estimate (2026-11-30): their count, the estimate, the unit
   * ("square", "window", "bath"…). Then low and high are the typical range for the estimate.
   */
  count?: { qty: number; estimate: number; unit: string };
}

/** Why a GO was withheld. */
export interface GateReason {
  /**
   * LOW_CONFIDENCE: the comparable sales are weak. RESALE_ABOVE_FULL: Deal Studio only, a resale the person typed above
   * the fully renovated value. OWN_RESALE: no sold prices could be had for the house, and the deal is worked on the
   * resale value the person entered (own-resale.ts). AREA_UNTESTED is on deals saved before 2026-11-30 only: until then
   * no result on real sold prices was a GO. SAVED_BEFORE: a deal saved before 28 November (gate.ts regated). NOT_SEALED:
   * a saved result whose seal did not check out when it was saved (ArvEstimate.unconfirmed). NO_PHOTOS: a deal finder
   * home whose photos could not be had, worked on the person's repair choice (Report.noPhotos).
   */
  code: "AREA_UNTESTED" | "LOW_CONFIDENCE" | "RESALE_ABOVE_FULL" | "OWN_RESALE" | "SAVED_BEFORE" | "NOT_SEALED" | "NO_PHOTOS";
  /** What is open, in plain words. */
  message: string;
  /** What would clear it. */
  clears: string;
}

export interface SensitivityCell {
  arvDeltaPct: number;
  rehabDeltaPct: number;
  profit: number;
}

export interface DealResult {
  verdict: Verdict;
  /** The single number that decided the verdict, in plain words. */
  decidingFactor: string;
  purchasePrice: number;
  arv: number;
  rehabWithReserve: number;
  holdingCost: number;
  financingCost: number;
  closingBuy: number;
  closingSell: number;
  /** Every cost of the deal: what the resale must pay back. A partner's share is not among them (partnerCut). */
  totalCost: number;
  /** A partner's share of the profit, taken after the costs: profit = resale - totalCost - partnerCut. Absent: none. */
  partnerCut?: number;
  profit: number;
  /** Profit / cash-equivalent cost basis. */
  roi: number;
  maxAllowableOffer: number;
  /** When no price makes the target (maxAllowableOffer below zero): how far a price of $0 misses it by. */
  shortAtZero?: number;
  /** The profit the max offer was solved for. Absent on deals saved before 2026-11-28 (they did not keep it). */
  targetProfit?: number;
  askingVsMao: number;
  sensitivity: SensitivityCell[];
  worstCaseProfit: number;
  /** Set when the deal math said GO and the verdict shown is CHECK THE COMPS or CHECK FIRST: why. */
  withheld?: GateReason[];
  /**
   * The comparable sales are weak (Low confidence), so the deal is worked from the low end of the resale range
   * (lib/engine/confidence.ts carefulResale): `low` is the resale used (`arv`), `middle` what it would have used (the
   * middle of the range, or what the planned work reaches), `high` the top of the range. Absent: not applied.
   */
  careful?: { low: number; middle: number; high: number };
  /**
   * Set on a result worked the careful way (real sold prices) whose comparable sales are weak: the low end of the
   * resale range. No resale of this deal is worked above it: not the analysis' own (where it would have been, `careful`
   * says so), and not a scope's estimate in Deal Studio (lib/engine/advisor.ts AdvisorBase.cap). A plan that reaches
   * less than the low end is worked from what it reaches: then `lowEnd` is set and `careful` is not.
   */
  lowEnd?: number;
  /**
   * Which resale value `arv` is (2026-11-28): "after-plan" = what the planned renovation reaches (a full analysis);
   * "fully-renovated" = the comps' renovated value, the work taken as bringing the house up to them (Quick numbers).
   * "own" (2026-11-30) = no sold prices could be had for the house, and `arv` is the resale value the person entered
   * (lib/engine/own-resale.ts); until they enter one it is not a number, and nothing that rests on it is either.
   * Absent on deals saved before 2026-11-28: their `arv` is the fully renovated value.
   */
  resaleBasis?: "after-plan" | "fully-renovated" | "own";
  /** The comps' fully renovated value, for comparison with `arv`. Absent on deals saved before 2026-11-28. */
  fullyRenovated?: number;
  /**
   * With "after-plan": "none" = the plan brings every part the photos show below par up to par; "absorbed" = it leaves
   * parts below par but the block's ceiling stops the value there anyway; "costs" = what it leaves costs resale.
   */
  belowPar?: "none" | "absorbed" | "costs";
  /**
   * Deal Studio's advisor only (never on an analysis): where the resale of a changed scope comes from. "estimate" = the
   * estimate for the scope chosen (placeholder rates); "kept" = a value kept when the scope changed after it; "mine" =
   * typed by the person. Absent: the analysis' own resale (resaleBasis says which).
   */
  resaleChoice?: "estimate" | "kept" | "mine";
  /**
   * Deal Studio's advisor only: the resale rests on the plan's placeholder shares of what each part adds (a scope's
   * estimate, or the analysis' own when its plan leaves part of the house below par). Absent: belowPar "costs" says it.
   */
  resaleEstimated?: boolean;
  /** Deal Studio's advisor only: the lines whose cost used is below the typical range for the work. */
  costsBelowTypical?: CostBelowTypical[];
  /** The terms the deal was worked out with (2026-11-28, Deal Studio). Absent on deals saved before then. */
  terms?: DealTerms;
  /** Every line of the deal's money, when it was worked out from itemised terms (DealInputs.money). */
  lines?: MoneyLines;
}

export interface RehabRange {
  low: number;
  likely: number;
  high: number;
}

export interface RiskFlag {
  code: string;
  message: string;
  /**
   * What the flag was worked out from, when the caller knows: the photos, the
   * listing, a number sent with the request, the provider's property record,
   * or the sales. The engine does not set it; the route that knows where
   * each input came from does.
   */
  basis?: "photos" | "listing" | "caller" | "record" | "sales";
}

export interface Report {
  subject: PropertyFacts;
  asOf: string;
  arv: ArvEstimate;
  rehab: RehabRange;
  /**
   * Quick numbers (2026-11-30): the renovation nobody typed was priced as the price list's jobs for a house in this
   * condition (lib/engine/prices.ts REPAIR_RECIPES), from this list. Absent: not priced from the list.
   */
  rehabPrices?: {
    version: number;
    updatedAt: string;
    region: string;
    factor: number;
    inRegion: boolean | null;
    /** Where it was priced for, outside Seattle–Tacoma (2026-12-01; lib/engine/states.ts AreaStamp). Absent: the list's own prices. */
    area?: import("./states").AreaStamp;
    /** The outside (exterior, roof, windows, yard) was left out: usually the association's (a condo, a townhome that pays one). */
    shared?: true;
  };
  deal: DealResult;
  riskFlags: RiskFlag[];
  /** Plain-language reasons, in the order they should be read. */
  narrative: string[];
  /**
   * No photos were read (2026-11-30, the owner's "Full analysis never stops"): a home handed over by the deal finder
   * whose photos could not be had is worked on the repair the person chose in the finder (prices.ts REPAIR_RECIPES), not
   * on what the house needs. Such a result is never a GO (gate.ts NO_PHOTOS). Absent: the work was read from photos, or
   * (Quick numbers) from the condition the person gave.
   */
  noPhotos?: NoPhotos;
}

/** The repair a deal finder search expects: the work a home without photos is worked on (screen.ts REPAIR_CONDITION). */
export type FinderRepair = "light" | "medium" | "heavy";

/** What a result says when no photos were read for it: the repair it was worked on instead. */
export interface NoPhotos {
  repair: FinderRepair;
}
