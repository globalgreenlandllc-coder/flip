import { DEFAULT_MARKET_CONFIG } from "./defaults";
import { advisedChoices, renovationBasis, scopePlan, type CategoryKey, type CategoryNeeds, type PlanAction } from "./renovation";
import type { PropertyFacts } from "./types";

/*
 * The landing page's first-screen picture ("what RenoFlip sees", components/landing/hero-house.tsx): a made-up rambler
 * (public/brand/concept-exterior.jpg, an AI-generated illustration) with five spots on it. What is said at each spot:
 *
 *   - what the photos show: a sample reading of the illustration, written here. It is the sample's input, the way the
 *     sample deal's prices are (components/landing/sample-deal.tsx): made up, and marked SAMPLE DATA on the page.
 *   - the work the plan does there, why, and what it costs: NOT written here. They are a plan's own lines, worked out
 *     by the planner a result runs on (lib/engine/renovation.ts scopePlan, on its advised options), from the sample's
 *     needs below and the sample deal's resale value. No cost on the picture is typed: a spot whose part has no line
 *     of its own in a plan (the front door: it is counted in the exterior line) shows no number.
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
