import { DEFAULT_MARKET_CONFIG } from "./defaults";
import { advisedChoices, renovationBasis, scopePlan, type CategoryKey, type CategoryNeeds, type PlanAction } from "./renovation";
import type { PropertyFacts } from "./types";

/*
 * The landing page's sample house ("a sample of what RenoFlip points out": the first screen's picture until 2026-12-01;
 * its lines still price the Kitchen and Exterior tabs of "See the work", components/landing/before-after.tsx):
 * a made-up rambler (public/brand/concept-exterior.jpg, an AI-generated illustration) with five spots on it. What is
 * said at each spot:
 *
 *   - the sample reading: what a reading of the illustration might say, written here. It is the sample's input, the
 *     way the sample deal's prices are (components/landing/sample-deal.tsx): made up, and marked SAMPLE DATA on the
 *     page. RenoFlip did not read it.
 *   - the work the plan does there, why, and what it costs: NOT written here. They are a plan's own lines, worked out
 *     by the planner a result runs on (lib/engine/renovation.ts scopePlan, on its advised options), from the sample's
 *     needs below and the sample deal's resale value at the market-ready level, at the planner's placeholder rates. No
 *     cost on the picture is typed. A spot whose part has no line of its own in a plan (the front door: it is counted
 *     in the exterior line) shows the line it is counted in, and its whole cost, and says so.
 *
 * And the landing's kitchen comparison (components/landing/before-after.tsx): what the same planner prices that kitchen
 * at, both ways (kitchenOptions).
 */

/** A spot on the picture. `x`, `y`: where it stands on the "before" half, in per cent of the box. */
export interface HeroSpot {
  id: "roof" | "siding" | "entry" | "windows" | "yard";
  title: string;
  x: number;
  y: number;
  /** The sample reading: what the photos show there. */
  shows: string;
  /** The plan's line that prices it. */
  line: CategoryKey;
  /** Whether the line is this spot's own, or one it is counted in with other things (the door, in the exterior line). */
  own: boolean;
}

export const HERO_SPOTS: HeroSpot[] = [
  { id: "roof", title: "Roof", x: 40, y: 30, shows: "Moss across the shingles, thickest toward the eaves.", line: "roof", own: true },
  { id: "siding", title: "Siding and paint", x: 30, y: 46, shows: "Faded siding, stained under the windows, and tired trim.", line: "exterior", own: true },
  { id: "entry", title: "Front door and entry", x: 59, y: 49, shows: "A worn door, an old porch light and weathered steps.", line: "exterior", own: false },
  { id: "windows", title: "Windows", x: 81, y: 45, shows: "Peeling paint on the frames. The glass looks sound.", line: "windows", own: true },
  { id: "yard", title: "Yard", x: 33, y: 86, shows: "An overgrown lawn, weeds through the path and shaggy shrubs.", line: "landscaping", own: true },
];

/**
 * The sample's needs: what the reading above says each part needs. A refresh everywhere the picture shows wear; the
 * parts a front photo cannot show (the kitchen, the baths, the systems inside) are not seen, and stay out of the
 * picture's spots.
 */
export const HERO_NEEDS: CategoryNeeds = {
  kitchen: "unknown",
  baths: "unknown",
  flooring: "unknown",
  paint: "unknown",
  exterior: "refresh",
  landscaping: "refresh",
  windows: "refresh",
  roof: "refresh",
  electrical: "unknown",
  plumbing: "unknown",
  hvac: "unknown",
  basement: "unknown",
};

/** The made-up house in the picture: a one-storey rambler. None of these is shown; the lines at the spots are flat-priced. */
const HERO_HOUSE: PropertyFacts = { id: "landing-sample", lat: 0, lng: 0, submarket: "sample", sqft: 1_480, lotSqft: null, beds: 3, baths: 1, yearBuilt: 1962, garage: null, condition: "dated" };

/**
 * What the planner's prices are, in words, wherever a cost from this file is shown. One place, so the price list (which
 * replaces the placeholder rates) changes it once.
 */
export const SAMPLE_COST_WORDS = "placeholder contractor rates for the Seattle area, not quotes";

/** What a plan's line does, in a word or two. */
const ACTION: Record<PlanAction, string> = { refresh: "Refresh", replace: "Replace", required: "Required work", inspect: "Check on the walkthrough", skip: "Leave as it is" };

/** The same as a sentence about the line: "Refresh the windows.", "Required work on the roof." */
function does(action: PlanAction, label: string): string {
  const part = label.toLowerCase();
  if (action === "refresh") return `Refresh the ${part}.`;
  if (action === "replace") return `Replace the ${part}.`;
  if (action === "required") return `Required work on the ${part}.`;
  if (action === "inspect") return `Check the ${part} on the walkthrough.`;
  return `Leave the ${part} as it is.`;
}

export interface HeroFinding extends HeroSpot {
  /** The plan line's own name ("Exterior / curb appeal"). */
  lineLabel: string;
  /** What the plan does with the line, in a word or two and as a sentence, and the planner's own reason. */
  action: string;
  does: string;
  reason: string;
  /** The line's likely cost and its range, from the planner. Null: the plan spends nothing on it. */
  cost: { likely: number; low: number; high: number } | null;
}

/**
 * The five spots with their plan lines, for a sample house whose renovated resale value is `arv` (the sample deal's,
 * so the picture and the sample below it are one house).
 */
export function heroFindings(arv: number): HeroFinding[] {
  const basis = renovationBasis({ subject: HERO_HOUSE, currentCondition: HERO_HOUSE.condition, needs: HERO_NEEDS, arvPoint: arv, ceiling: null, config: DEFAULT_MARKET_CONFIG });
  const plan = scopePlan(basis, advisedChoices(basis), { mode: "advise" });
  return HERO_SPOTS.map((spot) => {
    const item = plan.items.find((i) => i.key === spot.line);
    if (!item) throw new Error(`the plan has no ${spot.line} line`);
    const spends = item.costLikely > 0;
    return { ...spot, lineLabel: item.label, action: ACTION[item.action], does: does(item.action, item.label), reason: item.reason, cost: spends ? { likely: item.costLikely, low: item.costLow, high: item.costHigh } : null };
  });
}

/** A line's priced option for the sample house. */
export interface KitchenOption {
  option: "refresh" | "replace";
  likely: number;
  low: number;
  high: number;
}

/**
 * The landing's kitchen comparison: what the planner prices a dated kitchen at on the sample house, both ways (a refresh,
 * a full replace in the same layout), and which of the two it advises, for a house whose renovated resale value is `arv`.
 * The kitchen is read as needing a full replace (the "before" picture: worn oak cabinets, old laminate, old appliances);
 * the planner weighs both options for such a kitchen and advises the one that nets more.
 */
export function kitchenOptions(arv: number): { refresh: KitchenOption; replace: KitchenOption; advised: "refresh" | "replace" } {
  const needs: CategoryNeeds = { ...HERO_NEEDS, kitchen: "replace" };
  const basis = renovationBasis({ subject: HERO_HOUSE, currentCondition: HERO_HOUSE.condition, needs, arvPoint: arv, ceiling: null, config: DEFAULT_MARKET_CONFIG });
  const priced = (option: "refresh" | "replace"): KitchenOption => {
    const item = scopePlan(basis, { kitchen: option }, { mode: "chosen" }).items.find((i) => i.key === "kitchen");
    if (!item || item.costLikely <= 0) throw new Error(`the plan has no ${option} for the kitchen`);
    return { option, likely: item.costLikely, low: item.costLow, high: item.costHigh };
  };
  const advised = advisedChoices(basis).kitchen;
  if (advised !== "refresh" && advised !== "replace") throw new Error("the planner advises no work on the kitchen");
  return { refresh: priced("refresh"), replace: priced("replace"), advised };
}
