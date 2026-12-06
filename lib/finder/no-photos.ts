import { REPAIR_CONDITION } from "@/lib/engine/screen";
import { REPAIR_RECIPES } from "@/lib/engine/prices";
import { SHARED_REASON, type CategoryKey, type CategoryNeeds, type RenovationPlan } from "@/lib/engine/renovation";
import type { FinderRepair } from "@/lib/engine/types";
import { isFinderRepair } from "@/lib/engine/no-photos-mark";
import type { PhotoAssessment } from "@/lib/vision/schema";

/**
 * A deal finder home whose photos could not be had (2026-11-30, the owner's "Full analysis never stops": "when click to
 * full analyze should automatically go this link to analyse with no extra step to paste").
 *
 * The full analysis still runs. The work is the repair the person chose in the finder, priced from the price list job by
 * job (prices.ts REPAIR_RECIPES: the same jobs the finder's first look priced, so the two agree), and nothing is said to
 * be read from the house. Every category the repair does not name is left as it is; the result says so, and it is never a
 * GO (lib/engine/gate.ts NO_PHOTOS). Pure: no network.
 */

export const REPAIRS: FinderRepair[] = ["light", "medium", "heavy"];

export const isRepair = isFinderRepair;

/** The repair level as the finder names it: "Medium". */
export const REPAIR_NAME: Record<FinderRepair, string> = { light: "Light", medium: "Medium", heavy: "Heavy" };

/**
 * The one short note a result no photos were read for carries. (Any value: a repair it does not know is not named.)
 * The choice is the person's wherever they made it: in Find deals, or (since 2026-12-05) on the analysis form, for a
 * link its site would not let RenoFlip read (lib/listing/refused.ts). So the words do not say where.
 */
export function noPhotosNote(repair: FinderRepair): string {
  return `No photos read: the work is your ${isFinderRepair(repair) ? `${REPAIR_NAME[repair]} ` : ""}repair choice, not read from the house.`;
}

/** What the repair choice is, in words: "the kitchen remodeled, the bathrooms refreshed, …". (A repair it does not know: "the repair you chose".) */
export function repairWords(repair: FinderRepair): string {
  return isFinderRepair(repair) ? REPAIR_RECIPES[REPAIR_CONDITION[repair]].words : "the repair you chose";
}

const CATEGORIES: CategoryKey[] = ["kitchen", "baths", "flooring", "paint", "exterior", "landscaping", "windows", "roof", "electrical", "plumbing", "hvac", "basement"];

/** Each part's work in this repair: the recipe's level where it names the part, left as it is ("none") where it does not. */
export function repairNeeds(repair: FinderRepair): CategoryNeeds {
  const needs = Object.fromEntries(CATEGORIES.map((k) => [k, "none"])) as unknown as CategoryNeeds;
  for (const [key, level] of REPAIR_RECIPES[REPAIR_CONDITION[repair]].jobs) needs[key] = level;
  return needs;
}

/**
 * The stand-in for a photo reading: the condition the repair stands for, its work part by part, no rooms, no red flags,
 * and a summary that says no photos were read. The plan is worked from it exactly as from a reading.
 */
export function repairChoiceAssessment(repair: FinderRepair): PhotoAssessment {
  return {
    overallCondition: REPAIR_CONDITION[repair],
    summary: `No photos were read. The work is your ${REPAIR_NAME[repair].toLowerCase()} repair choice: ${repairWords(repair)}.`,
    rooms: [],
    categoryNeeds: repairNeeds(repair),
    redFlags: [],
    unknowns: [],
  };
}

/**
 * The plan's lines said as the repair choice, not as what photos showed: a part the repair names is "In your Medium
 * repair choice", one it does not is "Not in your Medium repair choice: left as it is". What each costs is unchanged.
 */
export function repairChoicePlan(plan: RenovationPlan, repair: FinderRepair): RenovationPlan {
  const name = REPAIR_NAME[repair];
  const items = plan.items.map((i) => {
    // A condo's or townhome's outside left out keeps saying why.
    if (i.reason === SHARED_REASON) return i;
    if (i.need === "none") return { ...i, reason: `Not in your ${name} repair choice: left as it is. No photos were read to say what it needs.` };
    // What the plan said beyond the photos is kept: the block's ceiling, and bathrooms priced at an assumed count.
    const kept = ["The block tops out near", "The number of bathrooms is not known"].map((s) => i.reason.indexOf(s)).filter((at) => at >= 0);
    const tail = kept.length ? ` ${i.reason.slice(Math.min(...kept))}` : "";
    const work = i.action === "replace" ? "replaced" : i.action === "refresh" ? "refreshed" : i.need === "replace" ? "replaced" : "serviced";
    return { ...i, reason: `In your ${name} repair choice: ${work}. No photos were read to say what it needs.${tail}` };
  });
  return { ...plan, items };
}
