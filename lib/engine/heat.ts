import { lowWordsFor, weakComps } from "./confidence";

/**
 * How promising a home of Find deals is at its asking price (lib/engine/screen.ts works it out; this file only names
 * it, so the page can read a screen without the valuation engine in the browser).
 *
 *   hot      the target profit is reached, on solid comparable sales
 *   check    it is reached, but only on weak ones (Low confidence), worked from the low end of what they sold for:
 *            "Check the comps"
 *   warm     some profit, short of the target
 *   cold     no profit
 *   unknown  nothing to value it against
 *
 * Weak comparable sales (2026-11-30, the owner's decision "Check the comps"): a home is never hot on them, for the same
 * reason a result is never a GO on them, by one rule (confidence.ts weakComps; lib/engine/gate.ts gateReasons). The
 * first look searches no further than a mile and a year; where it finds fewer than five sales like the home there, or
 * their prices lie far apart, a full analysis may have to search wider, and its low end can lie far under the first
 * look's. A closer look (lib/data/deal-finder.ts check) looks again the way a full analysis does: wider where there are
 * few sales (it widens until five are found), on the same mile and year where they are only far apart in price.
 *
 * Pure: no React, no network.
 */
export type Heat = "hot" | "check" | "warm" | "cold" | "unknown";
export const HEATS: readonly Heat[] = ["hot", "check", "warm", "cold", "unknown"];

/** The order homes are listed in: hot first, then the ones to check the comps of, warm, cold and unknown. */
export const HEAT_RANK: Record<Heat, number> = { hot: 0, check: 1, warm: 2, cold: 3, unknown: 4 };

/**
 * Hot when the profit wanted is reached (to the dollar: a profit equal to the target is hot) on solid comparable
 * sales; "check" when it is reached only on weak ones (`weak`: confidence.ts weakComps, the gate's rule); warm with
 * some profit short of it, cold with none.
 */
export function heatOf(profit: number, target: number, weak = false): Exclude<Heat, "unknown"> {
  return profit >= target ? (weak ? "check" : "hot") : profit > 0 ? "warm" : "cold";
}

/**
 * A screen's heat by today's rule, whatever was kept or sent: a screen worked out before 2026-11-30 could be "hot" on
 * weak comparable sales, and it is "check" here; a heat this code does not know, or none, is "unknown". What Find deals
 * shows, counts and offers to check is this, never the word as it was kept.
 */
export function heatShown(screen: { heat?: unknown; arv?: { confidence?: unknown } | null } | null | undefined): Heat {
  const heat = screen?.heat;
  if (heat === "hot" && weakComps(screen?.arv)) return "check";
  return typeof heat === "string" && (HEATS as readonly string[]).includes(heat) ? (heat as Heat) : "unknown";
}

/** What a screen keeps of a value, as far as saying why it is weak goes (lib/engine/screen.ts ScreenResult.arv). */
export interface ScreenValueWhy {
  confidence?: unknown;
  comps: number;
  /** Absent on a screen kept before 2026-11-30. */
  spreadPct?: number;
  radiusMiles: number;
  months: number;
  lowBecause?: readonly unknown[];
}

/** Why a home's value is weak, in a few words ("only 3 comparable sales"), from what its screen keeps. Empty: not weak, or no reason kept. */
export function screenLowWords(arv: ScreenValueWhy | null | undefined): string[] {
  if (!arv || !weakComps(arv)) return [];
  return lowWordsFor({ comps: arv.comps, spreadPct: arv.spreadPct, radiusMiles: arv.radiusMiles, months: arv.months, lowBecause: arv.lowBecause });
}
