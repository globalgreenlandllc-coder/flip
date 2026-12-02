/**
 * What the landing page's free plan says about the sold-price lookups (the review of 2026-11-30): how many there are,
 * what uses them, and what happens when they run out. Every number is read from where the server enforces or spends
 * it, so the page cannot promise a person more than the whole site has.
 *
 * Pure: the words only.
 */
import type { DataBudget } from "./budget";
import { MAX_CHECK, MAX_LISTING_PAGES, MOST_PER_ZIP } from "./deal-finder";
import { MAX_SEARCHES } from "./house-data";

/** The most one house costs in a closer look: its own record, and MAX_SEARCHES searches of the homes sold around it. */
export const MOST_PER_HOUSE = 1 + MAX_SEARCHES;
/** The most an analysis costs: a house's, and once a week its zip code's market statistics (lib/data/zip-stats.ts). */
export const MOST_PER_ANALYSIS = MOST_PER_HOUSE + 1;
/** The least a house not looked up before costs: its record and one search. */
export const LEAST_PER_HOUSE = 2;
/** The least a zip code not searched that day costs: its homes for sale, and one page of its sold homes. */
export const LEAST_PER_ZIP = MAX_LISTING_PAGES + 1;

/**
 * What happens when the lookups run out, in one sentence kept apart from the rest: an analysis and a search do not do
 * the same thing (lib/data/house-data.ts hands back a house with no sold prices and says why, and the analysis shows
 * what is real and asks for the person's resale value, lib/engine/own-resale.ts; lib/data/deal-finder.ts leaves the
 * zip code unsearched and says why). Until 2026-11-30 an analysis fell back to the demo's made-up data, marked DEMO.
 */
export const WHEN_LOOKUPS_RUN_OUT = "When they run out, an analysis says so and makes nothing up: it shows the photo reading and the renovation's cost, and asks for the resale value you expect; a search says so and does not search that ZIP code.";

export interface LookupWords {
  /** How many there are: everyone's budget, and one person's share of it where that is smaller. */
  budget: string;
  /** What an analysis, a search and a closer look use. */
  uses: string;
  /** What happens when they run out. */
  runOut: string;
}

/**
 * `budget`: the one in force (lib/data/budget.ts dataBudgetFromEnv, through rentcastFromEnv). A person never has more
 * than everyone has: with the two numbers as the code has them (40 and 30), or with only one of the two settings
 * changed on the project, the smaller is the one that binds, and it is the one said. Where a person's share is not
 * smaller than everyone's budget, only the budget is said.
 */
export function lookupWords(budget: DataBudget, /** What one subscriber of the monthly plan may use (plan.lookups), where that is more than anyone's share. */ subscriber = 0): LookupWords {
  const everyone = budget.requests;
  const person = Math.min(budget.perPerson, everyone);
  const onPlan = Math.min(subscriber, everyone);
  const all = "RenoFlip has " + everyone + " in any " + budget.windowDays + " days for everyone together";
  return {
    budget: person < everyone ? all + ", and one person may use up to " + person + " of them" + (onPlan > person ? " (" + onPlan + " on the monthly plan)." : ".") : all + ".",
    uses:
      "An analysis uses " + LEAST_PER_HOUSE + " to " + MOST_PER_ANALYSIS + " lookups; a search " + LEAST_PER_ZIP + " to " + MOST_PER_ZIP + " for each ZIP code not searched that day (its market figures once a week among them); a closer look (“Check the hot ones”) " + LEAST_PER_HOUSE + " to " + MOST_PER_HOUSE + " for each home, " + MAX_CHECK + " homes at most.",
    runOut: WHEN_LOOKUPS_RUN_OUT,
  };
}
