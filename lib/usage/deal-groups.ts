/**
 * Home's "My deals" strip (the design concept of 2026-12-01): the saved deals counted by where each stands today, by
 * the one colour rule a deal's card uses (lib/engine/deal-line.ts through savedStanding). Only what exists is
 * counted: the deals as saved and read again today. Home gives it the pipeline's deals (not the ones passed on); their
 * stages are counted apart (lib/deal-stages.ts).
 *
 *   onTarget  the profit makes the target, on comparable sales that hold                   (green)
 *   short     some profit, short of the target, or one that does not hold on the downside (amber)
 *   toCheck   CHECK THE COMPS, CHECK FIRST, or waiting for the person's own resale value  (amber)
 *   noProfit  no profit at the asking price                                                (red)
 *
 * Pure: no React, no database.
 */
import { NEEDS_RESALE } from "../data/demo";
import { savedStanding, type DealFigures } from "./progress";

export interface DealGroups {
  saved: number;
  onTarget: number;
  short: number;
  toCheck: number;
  noProfit: number;
}

export function dealGroups(deals: DealFigures[], total = deals.length): DealGroups {
  const g: DealGroups = { saved: total, onTarget: 0, short: 0, toCheck: 0, noProfit: 0 };
  for (const d of deals) {
    if (d.verdict === NEEDS_RESALE) {
      g.toCheck++;
      continue;
    }
    const s = savedStanding(d);
    if (s === "makes") g.onTarget++;
    else if (s === "short" || s === "downside") g.short++;
    else if (s === "comps" || s === "check") g.toCheck++;
    else g.noProfit++;
  }
  return g;
}
