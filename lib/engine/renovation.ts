import type { CeilingResult, Condition, MarketConfig, PropertyFacts, RehabRange } from "./types";
import type { HouseAddOn, HousePrices, PriceConfidence, PriceListStamp, PriceUnit, PricedHouse } from "./prices";

/**
 * Renovation ROI model. Turns a photo assessment (what each category needs)
 * into a ranked plan: what to do, what to skip, and why, constrained by the
 * neighborhood ceiling so the plan never over-improves the block.
 *
 * Since the owner's decision of 2026-11-30 ("Follow the photos") a plan priced from the price list does the work the
 * photos say each part needs: a refresh where the reading says refresh, a replace where it says replace, systems as
 * required. What a part adds to the resale is still a placeholder share (below), so it no longer decides what the
 * analysis does; where that estimate says a line does not pay for itself, the line says so in one plain line
 * (paysNote), and "Find highest profit" (advisor.ts) is the search by the estimate. A plan priced from the old ranges
 * (a deal saved before the list) was advised by the estimate, and is worked out that way still.
 *
 * Value logic: bringing a house from its current condition tier to
 * "renovated" is worth (ARV - as-is value). Buyers attribute that uplift to
 * categories in known proportions (kitchen first, then baths, ...). A
 * category only earns its share if it is currently below par. Systems
 * (roof, electrical, plumbing, HVAC) do not add value: they avoid the
 * inspection discount, so they are "required", not "profit".
 */

export type Need = "none" | "refresh" | "replace" | "unknown";

export interface CategoryNeeds {
  kitchen: Need;
  baths: Need;
  flooring: Need;
  paint: Need;
  exterior: Need;
  landscaping: Need;
  windows: Need;
  roof: Need;
  electrical: Need;
  plumbing: Need;
  hvac: Need;
  basement: Need;
}

export type CategoryKey = keyof CategoryNeeds;

export interface CategoryCost {
  label: string;
  /** [low, high] per unit. */
  refresh: [number, number];
  replace: [number, number];
  unit: "flat" | "sqft" | "bath";
  /** Share of the renovated-condition uplift buyers attribute to this category. Shares sum to 1. */
  share: number;
  /** Fraction of the share a refresh captures when a full replace is what's needed. */
  refreshCapture: number;
  /** Systems avoid a discount rather than add value. */
  system: boolean;
}

/**
 * The lines of a plan: their names, the share of the uplift each earns, and which are systems. That side is unchanged.
 *
 * The cost ranges here are the PLACEHOLDER unit costs every plan was priced with before the price list (2026-11-30).
 * A plan is now priced from the price list (prices.ts: RenovationInput.priced, kept with the plan as
 * RenovationBasis.prices); these ranges are read only for a plan that carries no prices: a deal saved before the list,
 * which must go on giving back its own numbers.
 */
export const DEFAULT_RENOVATION_COSTS: Record<CategoryKey, CategoryCost> = {
  kitchen: { label: "Kitchen", refresh: [8_000, 15_000], replace: [25_000, 45_000], unit: "flat", share: 0.3, refreshCapture: 0.45, system: false },
  baths: { label: "Bathrooms", refresh: [3_000, 6_000], replace: [10_000, 18_000], unit: "bath", share: 0.2, refreshCapture: 0.45, system: false },
  flooring: { label: "Flooring", refresh: [3, 5], replace: [6, 9], unit: "sqft", share: 0.12, refreshCapture: 0.6, system: false },
  paint: { label: "Interior paint", refresh: [2.5, 4], replace: [2.5, 4], unit: "sqft", share: 0.1, refreshCapture: 1, system: false },
  exterior: { label: "Exterior / curb appeal", refresh: [6_000, 12_000], replace: [25_000, 45_000], unit: "flat", share: 0.1, refreshCapture: 0.55, system: false },
  landscaping: { label: "Landscaping", refresh: [2_000, 5_000], replace: [6_000, 12_000], unit: "flat", share: 0.04, refreshCapture: 0.6, system: false },
  windows: { label: "Windows", refresh: [1_500, 3_000], replace: [8, 14], unit: "flat", share: 0.05, refreshCapture: 0.3, system: false },
  roof: { label: "Roof", refresh: [1_500, 4_000], replace: [12_000, 25_000], unit: "flat", share: 0.03, refreshCapture: 0.5, system: true },
  electrical: { label: "Electrical", refresh: [1_500, 3_000], replace: [3_000, 6_000], unit: "flat", share: 0.02, refreshCapture: 0.5, system: true },
  plumbing: { label: "Plumbing", refresh: [2_000, 4_000], replace: [8_000, 15_000], unit: "flat", share: 0.02, refreshCapture: 0.5, system: true },
  hvac: { label: "Heating / cooling", refresh: [500, 1_500], replace: [8_000, 15_000], unit: "flat", share: 0.02, refreshCapture: 0.5, system: true },
  basement: { label: "Basement", refresh: [5_000, 12_000], replace: [20_000, 40_000], unit: "flat", share: 0, refreshCapture: 0.5, system: false },
};

export type PlanAction = "replace" | "refresh" | "required" | "inspect" | "skip";

/** Categories that decide a flip's budget. Unseen, they are budgeted as a refresh until inspected. */
const MAJOR: CategoryKey[] = ["kitchen", "baths", "roof", "electrical", "plumbing", "hvac"];

export interface PlanItem {
  key: CategoryKey;
  label: string;
  need: Need;
  action: PlanAction;
  costLow: number;
  costLikely: number;
  costHigh: number;
  valueAdded: number;
  net: number;
  /** net / costLikely. NaN when there is no cost. */
  roi: number;
  reason: string;
  /** Priced from the price list (2026-11-30): the share of the cost that is labor, how it was sized and priced, whether
   *  its quantity is an estimate, and how sure the list is of the price. Absent on a plan priced before the list. */
  labor?: number;
  how?: string;
  estimated?: boolean;
  confidence?: PriceConfidence;
  /** What it was sized by: the unit, how many of it, the price of one and the typical range for one. */
  sized?: { unit: PriceUnit; qty: number; price: number; low: number; high: number };
  /** The reason gives estimated amounts (what a refresh and a replace would add): shown with the ESTIMATE mark. */
  reasonEstimate?: boolean;
  /**
   * Where RenoFlip's rough estimate says the work does not pay for itself (2026-11-30): one plain line saying so, with
   * the ESTIMATE mark ("By RenoFlip's rough estimate this adds $13,657 for $15,000; flippers usually do it to sell; your
   * call."). Never a reason to call the line wrong.
   */
  estimateNote?: string;
}

/** A part the plan leaves below par, and the resale that costs (2026-11-28). */
export interface BelowPar {
  key: CategoryKey;
  label: string;
  /** "skipped": left as it is. "refresh-only": refreshed where a full replace was needed. */
  why: "skipped" | "refresh-only";
  /** Resale not reached because of it: the part's whole share of the uplift, or what a refresh does not capture. */
  lost: number;
}

/** What a line of the plan can be set to in Deal Studio's advisor: left as it is, refreshed, or replaced. */
export type ScopeOption = "skip" | "refresh" | "replace";

/** The option chosen for each line that can be chosen (lines left out keep the advised option). */
export type ScopeChoices = Partial<Record<CategoryKey, ScopeOption>>;

/**
 * What a plan is worked out from (2026-11-28, Deal Studio's advisor): kept with the plan so the browser can price
 * other scopes of the same house with the same arithmetic, without the server, the AI or a data provider. Plain
 * numbers only (it travels as JSON: no Infinity).
 */
export interface RenovationBasis {
  /** The comps' value the plan starts from (uncapped: the ceiling is applied by the plan). */
  arvPoint: number;
  asIsValue: number;
  uplift: number;
  /** The block's ceiling, where one applies; null when none does. */
  cap: number | null;
  sqft: number;
  baths: number | null;
  needs: CategoryNeeds;
  /**
   * The price list's prices for this house, as they stood when it was analysed (2026-11-30): every line's two options,
   * sized and priced. Kept with the plan so another scope is priced with the same prices in the browser, and so a saved
   * deal never changes when the list does. Absent on a plan saved before the list (priced from the old ranges).
   */
  prices?: HousePrices;
  /** The optional jobs photos cannot show, priced for this house: none is in the plan unless the person adds it. */
  addons?: HouseAddOn[];
  /** Which list the prices are from. */
  priceList?: PriceListStamp;
  /** Lines left out because the outside is usually the association's (a condo, a townhome). Absent: none. */
  shared?: CategoryKey[];
  /**
   * How the analysis advised the plan. "photos" (the owner's decision, 2026-11-30): each part at the work the photos say
   * it needs, priced from the list, whatever the rough value estimate says. Set on every plan priced from the price list.
   * Absent (a plan priced from the old ranges): a line was kept only where the estimate said it paid.
   */
  advice?: "photos";
  /**
   * What the deal puts on a line besides its price: the reserve and the loan's cost on its cost, the selling costs on what
   * it adds. A line is weighed with them, as "Find highest profit" weighs it, to say where the rough estimate has it not
   * paying for itself (paysNote); on a plan advised by the estimate (old ranges) they decided which lines were kept.
   * Absent: a line is weighed at its price and its value alone.
   */
  dealCosts?: DealCosts;
}

/** What the deal adds to a line's cost and takes off what it adds to the resale. */
export interface DealCosts {
  /** The reserve for what photos cannot show (0.12). */
  reserve: number;
  /** Selling costs, as a share of the resale (0.07). */
  sellPct: number;
  /** The loan's cost on money spent on the work: (rate × months / 12 + points) × loan-to-cost. */
  financeOnRehab: number;
}

/** The deal's costs from its terms (lib/engine/deal.ts costsAt: the loan is on the work with its reserve). */
export function dealCostsOf(t: { hiddenRiskReserve: number; closingSellPct: number; holdingMonths: number; financing: { rate: number; ltc: number; points: number } }): DealCosts {
  return { reserve: t.hiddenRiskReserve, sellPct: t.closingSellPct, financeOnRehab: ((t.financing.rate * t.holdingMonths) / 12 + t.financing.points) * t.financing.ltc };
}

export interface RenovationPlan {
  /** How the plan was worked out, for pricing other scopes (absent on plans saved before 2026-11-28). */
  basis?: RenovationBasis;
  /**
   * The resale value the PLANNED work reaches: the comps' fully renovated value less what the plan leaves below par
   * (leftBelowPar), never above the block's ceiling where it applies. This is the value the deal is worked out on.
   * Absent on plans saved before 2026-11-28.
   */
  afterPlanValue?: number;
  /** The comps' fully renovated value, capped by the ceiling where it applies: what afterPlanValue is when nothing is left below par. */
  fullValue?: number;
  /**
   * What the plan leaves below par, each with the resale it costs; the costs add up to fullValue − afterPlanValue, so
   * where the ceiling absorbs a loss the part is listed with less (or $0). Empty when every part the photos show below
   * par that carries value is brought to par.
   */
  leftBelowPar?: BelowPar[];
  /** Value of the house in its current condition. */
  asIsValue: number;
  /** ARV - as-is: the most any renovation can add. */
  uplift: number;
  /** Ceiling - as-is: what the block will actually pay for. Infinity when unknown. */
  headroom: number;
  ceilingBinds: boolean;
  finishLevel: "median" | "mid" | "mid-high";
  finishAdvice: string;
  items: PlanItem[];
  totals: { costLow: number; costLikely: number; costHigh: number; valueAdded: number; net: number };
  /** What to feed the deal: cost of every do + required item. */
  rehab: RehabRange;
}

export interface RenovationInput {
  subject: PropertyFacts;
  currentCondition: Condition;
  needs: CategoryNeeds;
  arvPoint: number;
  ceiling: CeilingResult | null;
  config: MarketConfig;
  costs?: Record<CategoryKey, CategoryCost>;
  /** The house priced from the price list (prices.ts priceHouse). Absent: the old ranges in `costs` price it. */
  priced?: PricedHouse;
  /** The deal's own costs on a line (dealCostsOf). Absent: a line is weighed at its price and value alone. */
  dealCosts?: DealCosts;
}

/**
 * A house whose bathroom count nobody gave is priced as having two, and its line in the plan says
 * so. One would be the least it can have, and the least is the number that flatters the deal.
 */
const BATHS_WHEN_UNKNOWN = 2;

function unitCost(range: [number, number], unit: CategoryCost["unit"], house: { sqft: number; baths: number | null }, key: CategoryKey): [number, number] {
  // Windows "replace" is priced per sqft of living area; its "refresh" is flat.
  const perSqft = unit === "sqft" || (key === "windows" && range[0] < 100);
  const mult = perSqft ? house.sqft : unit === "bath" ? Math.max(1, house.baths ?? BATHS_WHEN_UNKNOWN) : 1;
  return [range[0] * mult, range[1] * mult];
}

function mid([lo, hi]: [number, number]): number {
  return (lo + hi) / 2;
}

/** A line's option, priced for this house: the range, the cost used, and (from the price list) what it rests on. */
interface OptionCost {
  low: number;
  likely: number;
  high: number;
  labor?: number;
  how?: string;
  estimated?: boolean;
  confidence?: PriceConfidence;
  sized?: { unit: PriceUnit; qty: number; price: number; low: number; high: number };
  /** Priced by the bathroom. */
  perBath: boolean;
}

const NO_COST: OptionCost = { low: 0, likely: 0, high: 0, perBath: false };

/** What the plan of this house is worked out from: the as-is value, the uplift the comps allow, the ceiling. */
export function renovationBasis(input: RenovationInput): RenovationBasis {
  const { subject, currentCondition, needs, arvPoint, ceiling, config, priced } = input;
  const steps = config.conditionSteps;
  const base = arvPoint / (1 + steps.renovated);
  const asIsValue = base * (1 + steps[currentCondition]);
  const uplift = Math.max(0, arvPoint - asIsValue);
  return {
    arvPoint, asIsValue, uplift, cap: ceiling ? ceiling.value : null, sqft: subject.sqft, baths: subject.baths, needs,
    ...(priced ? { prices: priced.prices, addons: priced.addons, priceList: priced.list, ...(priced.shared.length ? { shared: [...priced.shared] } : {}), advice: "photos" as const } : {}),
    ...(input.dealCosts ? { dealCosts: input.dealCosts } : {}),
  };
}

/**
 * A line's two priced options, for this house: from the price list's prices kept with the plan, else (a plan saved
 * before the list) from the old ranges, the cost used being the middle of the range as it was then.
 */
function lineCosts(basis: RenovationBasis, key: CategoryKey, costs: Record<CategoryKey, CategoryCost>): { refresh: OptionCost; replace: OptionCost } {
  const listed = basis.prices?.[key];
  if (listed) {
    const of = (o: HousePrices[CategoryKey]["refresh"]): OptionCost => ({ low: o.low, likely: o.likely, high: o.high, labor: o.labor, how: o.how, estimated: o.estimated, confidence: o.confidence, sized: { unit: o.unit, qty: o.qty, price: o.price, low: o.unitLow, high: o.unitHigh }, perBath: o.unit === "bath" });
    return { refresh: of(listed.refresh), replace: of(listed.replace) };
  }
  const c = costs[key];
  const of = (range: [number, number]): OptionCost => {
    const r = unitCost(range, c.unit, basis, key);
    return { low: r[0], likely: mid(r), high: r[1], perBath: c.unit === "bath" };
  };
  return { refresh: of(c.refresh), replace: of(c.replace) };
}

/** What a line nets the way the deal counts it: what it adds, less selling costs, against its cost with the reserve and the loan's cost. */
function netForDeal(basis: Pick<RenovationBasis, "dealCosts">, value: number, cost: number): number {
  const d = basis.dealCosts;
  return d ? value * (1 - d.sellPct) - cost * (1 + d.reserve) * (1 + d.financeOnRehab) : value - cost;
}

const dollars = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

/**
 * Why the analysis leaves a line as it is, in numbers: each option's cost and what it is estimated to add, and what the
 * deal counts besides (2026-11-30). The amounts added are estimates: the reason is shown with the ESTIMATE mark.
 */
function noPayReason(basis: RenovationBasis, need: Need, refresh: { cost: number; adds: number }, replace: { cost: number; adds: number }): string {
  const d = basis.dealCosts;
  const counted = d ? " once the " + Math.round(d.reserve * 100) + "% reserve, the loan's cost and " + Math.round(d.sellPct * 100) + "% selling costs are counted" : "";
  if (need === "refresh") return "A refresh (" + dollars(refresh.cost) + ") is estimated to add " + dollars(refresh.adds) + ": it does not pay for itself here" + counted + ". Left as it is.";
  return "A refresh (" + dollars(refresh.cost) + ") is estimated to add " + dollars(refresh.adds) + "; a replace (" + dollars(replace.cost) + ") about " + dollars(replace.adds) + ". Neither pays for itself here" + counted + ". Left as it is.";
}

/**
 * Where RenoFlip's rough value estimate says a line's work does not pay for itself the way the deal counts it (the
 * reserve and the loan's cost on its cost, the selling costs on what it adds), one plain line saying so; else null
 * (2026-11-30, the owner's decision). Flippers often do such work to sell, so it is the person's call, never "wrong".
 */
export function paysNote(basis: Pick<RenovationBasis, "dealCosts">, value: number, cost: number): string | null {
  if (!(cost > 0) || netForDeal(basis, value, cost) >= 0) return null;
  const d = basis.dealCosts;
  const adds = value < 0.5 ? "adds nothing" : `adds ${dollars(value)}`;
  const counted = value >= cost && d ? `, less than it costs once the ${Math.round(d.reserve * 100)}% reserve, the loan's cost and ${Math.round(d.sellPct * 100)}% selling costs are counted` : "";
  return `By RenoFlip's rough estimate this ${adds} for ${dollars(cost)}${counted}; flippers usually do it to sell; your call.`;
}

/** A line turned into a skip after it was priced: nothing priced stays on it (cost, value, how it was sized). */
function clearPricing(item: PlanItem): void {
  item.costLow = item.costLikely = item.costHigh = 0;
  item.valueAdded = item.net = 0;
  item.roi = NaN;
  delete item.labor;
  delete item.how;
  delete item.estimated;
  delete item.confidence;
  delete item.sized;
}

/** The reason a condo's or townhome's outside line is left out of the plan. */
export const SHARED_REASON = "Left out: a condo's or townhome's outside is usually the association's to keep up, not the owner's.";

/**
 * Whether a line can be chosen in the advisor: a part the photos show (at par or below), that is not a system. Systems
 * are required, and a part the photos do not show is budgeted until it is seen: neither can be switched off.
 */
export function isChoiceLine(key: CategoryKey, need: Need, costs: Record<CategoryKey, CategoryCost> = DEFAULT_RENOVATION_COSTS): boolean {
  return !costs[key].system && need !== "unknown";
}

/**
 * The option the analysis picks for each line that needs work, before the block's ceiling is applied. A plan priced
 * from the list follows the photos: a refresh where they say refresh, a replace where they say replace. A plan priced
 * from the old ranges: a refresh where a refresh brings it to par; where a full replace is needed, whichever of
 * replace or refresh nets more.
 */
export function advisedChoices(basis: RenovationBasis, costs: Record<CategoryKey, CategoryCost> = DEFAULT_RENOVATION_COSTS): ScopeChoices {
  const out: ScopeChoices = {};
  for (const key of Object.keys(costs) as CategoryKey[]) {
    const c = costs[key];
    const need = basis.needs[key] ?? "unknown";
    if (c.system || (need !== "refresh" && need !== "replace") || basis.shared?.includes(key)) continue;
    if (need === "refresh" || basis.advice === "photos") {
      out[key] = need;
      continue;
    }
    const { refresh, replace } = lineCosts(basis, key, costs);
    const fullValue = c.share * basis.uplift;
    out[key] = netForDeal(basis, fullValue, replace.likely) >= netForDeal(basis, fullValue * c.refreshCapture, refresh.likely) ? "replace" : "refresh";
  }
  return out;
}

/**
 * The plan for a scope of the house. "advise": the analysis' own rules. On a plan priced from the list they follow the
 * photos (basis.advice "photos"): every part at the work the photos say it needs, nothing dropped; the ceiling caps what
 * a line adds and says so. On a plan priced from the old ranges, the block's ceiling and a negative net turn a line
 * into a skip. "chosen": the person's choices are kept as chosen (the ceiling still caps what a line adds, but nothing
 * chosen is dropped), for Deal Studio's advisor. The value side never depends on a cost the person types: only on the
 * options (renovation.ts' own costs order the ceiling). Every line whose work does not pay for itself by the rough
 * estimate carries one line saying so (estimateNote).
 */
export function scopePlan(basis: RenovationBasis, choices: ScopeChoices, opts: { mode: "advise" | "chosen"; costs?: Record<CategoryKey, CategoryCost> }): RenovationPlan {
  const costs = opts.costs ?? DEFAULT_RENOVATION_COSTS;
  const advise = opts.mode === "advise";
  // The owner's decision (2026-11-30): the analysis' plan follows the photos; the estimate only speaks, it drops nothing.
  const byEstimate = advise && basis.advice !== "photos";
  const { asIsValue, uplift } = basis;
  const headroom = basis.cap !== null ? Math.max(0, basis.cap - asIsValue) : Number.POSITIVE_INFINITY;

  const items: PlanItem[] = [];

  for (const key of Object.keys(costs) as CategoryKey[]) {
    const c = costs[key];
    const need = basis.needs[key] ?? "unknown";
    const { refresh, replace } = lineCosts(basis, key, costs);
    const make = (action: PlanAction, cost: OptionCost, valueAdded: number, why: string): PlanItem => {
      const costLikely = cost.likely;
      const net = valueAdded - costLikely;
      // A cost that rests on an assumed number of bathrooms says so on its own line.
      const bathsKnown = typeof basis.baths === "number" && Number.isFinite(basis.baths) && basis.baths > 0;
      const reason = cost.perBath && !bathsKnown && costLikely > 0 ? `${why} The number of bathrooms is not known: priced as ${BATHS_WHEN_UNKNOWN}.` : why;
      const from = cost.how !== undefined && costLikely > 0 ? { labor: cost.labor, how: cost.how, estimated: cost.estimated, confidence: cost.confidence, sized: cost.sized } : {};
      return { key, label: c.label, need, action, costLow: cost.low, costLikely, costHigh: cost.high, valueAdded, net, roi: costLikely > 0 ? net / costLikely : NaN, reason, ...from };
    };
    const chosen = choices[key];

    // A condo's or townhome's outside: the association's, not the owner's to fix. No cost, no value, not choosable.
    if (basis.shared?.includes(key)) {
      items.push(make("skip", NO_COST, 0, SHARED_REASON));
      continue;
    }
    if (need === "none") {
      if (advise || !chosen || chosen === "skip") items.push(make("skip", NO_COST, 0, "Already at par for the block. Don't touch it."));
      else items.push(make(chosen, chosen === "replace" ? replace : refresh, 0, "Already at par for the block: this spend adds nothing the comps would pay for."));
      continue;
    }
    if (need === "unknown") {
      if (MAJOR.includes(key)) {
        items.push(make("inspect", refresh, 0, "Not in the photos. Budgeted as a refresh until you see it; a $0 line here would flatter the deal."));
      } else {
        items.push(make("inspect", NO_COST, 0, "Not visible in the photos. Verify on the walkthrough; the hidden-risk reserve covers surprises."));
      }
      continue;
    }
    if (c.system) {
      const cost = need === "replace" ? replace : refresh;
      items.push(make("required", cost, cost.likely, need === "replace"
        ? "Buyers and inspectors discount a failing system at 1.5–2× its cost. This is a condition of sale, not a profit item."
        : "Service and make presentable so it does not become an inspection negotiation."));
      continue;
    }

    const fullValue = c.share * uplift;
    if (advise) {
      if (need === "refresh") {
        items.push(make("refresh", refresh, fullValue, "A refresh brings this to par for the block; a full replace would not earn more."));
        continue;
      }
      // need === "replace": compare a full replace against a cheaper refresh.
      const replaceItem = make("replace", replace, fullValue, "Below par and buyers price it first. Full replace at mid-grade finish.");
      const refreshItem = make("refresh", refresh, fullValue * c.refreshCapture, "Full replace does not pay here; a refresh captures most of the value at a fraction of the cost.");
      items.push(choices[key] === "refresh" ? refreshItem : choices[key] === "replace" ? replaceItem : netForDeal(basis, replaceItem.valueAdded, replaceItem.costLikely) >= netForDeal(basis, refreshItem.valueAdded, refreshItem.costLikely) ? replaceItem : refreshItem);
      continue;
    }
    // The person's choice for a part the photos show below par.
    const option = chosen ?? (need === "refresh" ? "refresh" : "replace");
    if (option === "skip") {
      items.push(make("skip", NO_COST, 0, "Left as it is: it stays below par, and the resale counts that."));
    } else if (need === "refresh") {
      items.push(option === "refresh"
        ? make("refresh", refresh, fullValue, "A refresh brings this to par for the block; a full replace would not earn more.")
        : make("replace", replace, fullValue, "A full replace where a refresh brings it to par: it costs more and adds no more."));
    } else {
      items.push(option === "replace"
        ? make("replace", replace, fullValue, "Below par and buyers price it first. Full replace at mid-grade finish.")
        : make("refresh", refresh, fullValue * c.refreshCapture, "A refresh where a full replace is needed: it earns part of the value and the part stays below par."));
    }
  }

  // Ceiling cap: discretionary value is realized in ROI order until the block stops paying.
  let ceilingBinds = false;
  const discretionary = items
    .filter((i) => i.action === "replace" || i.action === "refresh")
    .sort((a, b) => b.roi - a.roi);
  let remaining = headroom;
  for (const item of discretionary) {
    const allowed = Math.max(0, Math.min(item.valueAdded, remaining));
    if (allowed < item.valueAdded) {
      ceilingBinds = true;
      item.valueAdded = allowed;
      item.net = allowed - item.costLikely;
      item.roi = item.costLikely > 0 ? item.net / item.costLikely : NaN;
      if (byEstimate && netForDeal(basis, allowed, item.costLikely) <= 0) {
        item.action = "skip";
        item.reason = `The block tops out near $${Math.round(basis.cap!).toLocaleString("en-US")}. This spend would not come back. Leave it clean and functional.`;
        clearPricing(item);
        continue;
      }
      if (!byEstimate) item.reason = `${item.reason} The block tops out near $${Math.round(basis.cap!).toLocaleString("en-US")}, so it adds ${allowed > 0 ? `only $${Math.round(allowed).toLocaleString("en-US")}` : "nothing"} here.`;
    }
    remaining -= allowed;
  }
  // On a plan advised by the estimate (priced from the old ranges), anything discretionary that still does not pay for
  // itself the way the deal counts it is left as it is (a person's own choice is kept as chosen). Its reason gives both
  // options' cost and estimated value in numbers.
  if (byEstimate) {
    for (const item of items) {
      if ((item.action === "replace" || item.action === "refresh") && netForDeal(basis, item.valueAdded, item.costLikely) < 0) {
        const c = costs[item.key];
        const { refresh, replace } = lineCosts(basis, item.key, costs);
        const full = c.share * uplift;
        const refreshAdds = item.need === "replace" ? full * c.refreshCapture : full;
        item.action = "skip";
        item.reason = noPayReason(basis, item.need, { cost: refresh.likely, adds: refreshAdds }, { cost: replace.likely, adds: full });
        item.reasonEstimate = true;
        clearPricing(item);
      }
    }
  }

  // A line doing work the rough estimate says does not pay for itself says so in one line (the analysis' plan keeps it:
  // it follows the photos; a person's choice is theirs). Systems are required, not weighed.
  for (const item of items) {
    if ((item.action !== "replace" && item.action !== "refresh") || costs[item.key].system || (item.need !== "refresh" && item.need !== "replace")) continue;
    const note = paysNote(basis, item.valueAdded, item.costLikely);
    if (note) item.estimateNote = note;
  }

  // The resale the planned work reaches. The comps value the house as renovated, every part at par. A part the
  // photos show below par that the plan leaves as it is does not earn its share of the uplift, and a refresh where a
  // full replace was needed earns only what a refresh captures. Systems are always done (required), and parts already
  // at par or not seen are counted as at par, as the comps value assumes. The ceiling caps the result where it
  // applies, so a part skipped only because the block would not pay for it costs nothing: the ceiling already stops
  // the value there, and it is not taken off twice.
  const belowPar: BelowPar[] = [];
  for (const item of items) {
    const c = costs[item.key];
    if (c.system || (item.need !== "refresh" && item.need !== "replace") || basis.shared?.includes(item.key)) continue;
    const share = c.share * uplift;
    let lost = 0;
    if (item.action === "skip") lost = share;
    else if (item.need === "replace" && item.action === "refresh") lost = share * (1 - c.refreshCapture);
    // A part with no share of the uplift (the basement) costs no resale to leave: it is not listed.
    if (lost > 0) belowPar.push({ key: item.key, label: c.label, why: item.action === "skip" ? "skipped" : "refresh-only", lost });
  }
  const arvPoint = basis.arvPoint;
  const cap = basis.cap !== null ? basis.cap : Number.POSITIVE_INFINITY;
  const fullValue = Math.min(arvPoint, cap);
  const shortfall = belowPar.reduce((s, b) => s + b.lost, 0);
  const afterPlanValue = Math.min(arvPoint - shortfall, cap);
  // Where the ceiling caps, part or all of what the plan leaves below par lies above what the block pays anyway: each
  // part's cost in resale is scaled to the real gap, so the parts listed add up to fullValue − afterPlanValue (all of
  // them $0 when the ceiling absorbs the whole of it).
  // (No ceiling under the comps' value: the gap is the shortfall itself, scale exactly 1.)
  const scale = cap >= arvPoint ? 1 : shortfall > 0 ? (fullValue - afterPlanValue) / shortfall : 0;
  const leftBelowPar = belowPar.map((b) => ({ ...b, lost: b.lost * scale }));

  const doing = items.filter((i) => i.action === "replace" || i.action === "refresh" || i.action === "required" || (i.action === "inspect" && i.costLikely > 0));
  const totals = {
    costLow: doing.reduce((s, i) => s + i.costLow, 0),
    costLikely: doing.reduce((s, i) => s + i.costLikely, 0),
    costHigh: doing.reduce((s, i) => s + i.costHigh, 0),
    valueAdded: doing.reduce((s, i) => s + i.valueAdded, 0),
    net: doing.reduce((s, i) => s + i.net, 0),
  };

  const headroomPct = basis.cap !== null ? (basis.cap - arvPoint) / arvPoint : null;
  let finishLevel: RenovationPlan["finishLevel"];
  let finishAdvice: string;
  if (headroomPct === null) {
    finishLevel = "mid";
    finishAdvice = "Ceiling unknown for this submarket. Stay at a mid-grade finish until comps prove the block pays for more.";
  } else if (headroomPct < 0.05) {
    finishLevel = "median";
    finishAdvice = "This house already sits at the top of its block. Hit the median finish level, keep it clean, and sell fast. Premium finishes will not be repaid.";
  } else if (headroomPct < 0.15) {
    finishLevel = "mid";
    finishAdvice = "Some headroom under the ceiling. Mid-grade finishes, no custom work.";
  } else {
    finishLevel = "mid-high";
    finishAdvice = "The block clears well above this ARV. Mid-high finishes in the kitchen and primary bath are likely to be repaid.";
  }

  // Order: required first, then do-items by net, then inspect, then skips.
  const order: Record<PlanAction, number> = { required: 0, replace: 1, refresh: 1, inspect: 2, skip: 3 };
  items.sort((a, b) => order[a.action] - order[b.action] || b.net - a.net);

  return {
    afterPlanValue,
    fullValue,
    leftBelowPar,
    asIsValue,
    uplift,
    headroom,
    ceilingBinds,
    finishLevel,
    finishAdvice,
    items,
    totals,
    rehab: { low: totals.costLow, likely: totals.costLikely, high: totals.costHigh },
  };
}

/** The analysis' plan for the house: its basis, the advised options, the analysis' rules. */
export function planRenovation(input: RenovationInput): RenovationPlan {
  const costs = input.costs ?? DEFAULT_RENOVATION_COSTS;
  const basis = renovationBasis(input);
  return { basis, ...scopePlan(basis, advisedChoices(basis, costs), { mode: "advise", costs }) };
}

/**
 * The plan when no sold prices could be had for the house (2026-11-30, lib/engine/own-resale.ts): what the photos say
 * each part needs, priced, and no value side at all. Nothing is ranked by profit, since nothing is known of what the
 * work adds: a part that needs a refresh is refreshed, one that needs replacing is replaced, systems are required,
 * and a part the photos do not show is budgeted as everywhere else. The person changes any of it in Deal Studio.
 */
export function costOnlyPlan(input: { subject: Pick<PropertyFacts, "sqft" | "baths">; needs: CategoryNeeds; costs?: Record<CategoryKey, CategoryCost>; priced?: PricedHouse }): RenovationPlan {
  const costs = input.costs ?? DEFAULT_RENOVATION_COSTS;
  const priced = input.priced;
  // Priced from the price list where it is given (2026-11-30), kept with the plan as any analysis' are; a condo's
  // outside is left out the same way.
  const basis: RenovationBasis = {
    arvPoint: 0, asIsValue: 0, uplift: 0, cap: null, sqft: input.subject.sqft, baths: input.subject.baths, needs: input.needs,
    ...(priced ? { prices: priced.prices, addons: priced.addons, priceList: priced.list, ...(priced.shared.length ? { shared: [...priced.shared] } : {}), advice: "photos" as const } : {}),
  };
  const choices: ScopeChoices = {};
  for (const key of Object.keys(costs) as CategoryKey[]) {
    const need = input.needs[key] ?? "unknown";
    if (!costs[key].system && (need === "refresh" || need === "replace") && !basis.shared?.includes(key)) choices[key] = need;
  }
  const plan = costOnly(scopePlan(basis, choices, { mode: "chosen", costs }));
  const items = plan.items;
  return {
    basis,
    ...plan,
    items,
    finishLevel: "mid",
    finishAdvice: "No sold prices were found for this house, so RenoFlip cannot say what finish level its block pays for. Stay at a mid-grade finish unless nearby renovated sales show the block pays for more.",
  };
}

/**
 * A scope's plan with its value side taken out, for a house no sold prices could be had for: every line says what it
 * is and what it costs, and none says what it adds or earns (there is nothing to draw that from). Used for the plan of
 * the analysis (costOnlyPlan) and for every scope the person chooses after it (lib/engine/advisor.ts scopeOf).
 */
export function costOnly(plan: RenovationPlan): RenovationPlan {
  const items = plan.items.map((i) => {
    let reason = i.reason;
    // A condo's or townhome's outside left out keeps saying why; no line says what it adds, nor whether it pays.
    const { estimateNote: _none, ...item } = i;
    void _none;
    if (i.reason === SHARED_REASON) return { ...item, valueAdded: 0, net: i.costLikely > 0 ? -i.costLikely : 0, roi: Number.NaN };
    if (i.action === "skip") reason = i.need === "refresh" || i.need === "replace" ? "Left as it is." : "The photos show nothing to do here.";
    else if (i.action === "refresh") reason = i.need === "refresh" ? "The photos show it needs a refresh." : i.need === "replace" ? "A refresh where the photos show a full replace is needed." : "A refresh of a part the photos show at par.";
    else if (i.action === "replace") reason = i.need === "replace" ? "The photos show it needs replacing." : i.need === "refresh" ? "A full replace where the photos show a refresh would do." : "A replace of a part the photos show at par.";
    else if (i.action === "required") reason = i.need === "replace" ? "A failing system: a condition of sale, whatever the house sells for." : "Service it and make it presentable, so it does not become an inspection negotiation.";
    // A cost that rests on an assumed number of bathrooms keeps saying so.
    if (i.reason.includes("The number of bathrooms is not known") && !reason.includes("not known")) reason = `${reason} The number of bathrooms is not known: priced as ${BATHS_WHEN_UNKNOWN}.`;
    return { ...item, valueAdded: 0, net: i.costLikely > 0 ? -i.costLikely : 0, roi: Number.NaN, reason };
  });
  return { ...plan, items, leftBelowPar: [], ceilingBinds: false, totals: { ...plan.totals, valueAdded: 0, net: plan.totals.costLikely > 0 ? -plan.totals.costLikely : 0 } };
}
