/**
 * How solid a resale value is, per house (2026-11-30, the owner's decision "Confidence per house": "No box. The resale
 * value gets a small mark, High, Medium or Low, with one short reason and a resale range. The verdict says GO when the
 * numbers work and the comps are solid. When they are weak, it says Check the comps, and the offer uses the careful end
 * of the range.").
 *
 * The level is the engine's own (lib/engine/arv.ts confidenceFor), from three measured facts about the comparable
 * sales the value was drawn from:
 *
 *   High    8 or more comps, their adjusted prices within 10% of each other (the 20th to the 80th percentile, as a
 *           share of the value), found within the first two steps of the search, and every one of them says the
 *           condition it sold in. Public records never say that, so a value from real sold prices is Medium at most.
 *   Medium  5 or more comps, within 18% of each other, found within the first three steps of the search.
 *   Low     anything less: fewer than 5 ("few"), 18% or more apart ("apart"), or found only by the widest steps of the
 *           search ("wide"). Each reason that holds is kept (ArvEstimate.lowBecause) and said.
 *
 * The range is the engine's own too: the 20th and the 80th percentile of the comps' adjusted prices, by weight
 * (ArvEstimate.low, .high), under the block's ceiling where it caps the value. Nothing here invents a number.
 *
 * What a Low value changes: the deal is worked from the low end of that range, not from its middle (carefulResale), and
 * where its numbers would say GO the verdict says CHECK THE COMPS (lib/engine/gate.ts). High and Medium change nothing:
 * the verdict is the numbers' own.
 *
 * Pure: no React, no network.
 */
import type { ArvEstimate, LowReason } from "./types";

export type Level = "High" | "Medium" | "Low";

export const levelOf = (arv: Pick<ArvEstimate, "confidence">): Level => (arv.confidence === "HIGH" ? "High" : arv.confidence === "MEDIUM" ? "Medium" : "Low");

/**
 * The resale a Low-confidence value is worked from: the low end of its range, where that is under what the deal would
 * use anyway (the middle of the range, or what the planned work reaches). Null: not Low, no range, or the deal's own
 * resale is already at or under the low end (a plan that leaves much of the house below par).
 */
export function carefulResale(arv: Pick<ArvEstimate, "confidence" | "low">, resale: number): number | null {
  if (arv.confidence !== "LOW" || !Number.isFinite(arv.low) || !Number.isFinite(resale)) return null;
  return arv.low < resale - 0.5 ? arv.low : null;
}

const miles = (n: number) => `${n} mile${n === 1 ? "" : "s"}`;

/** Why a value is Low, each reason that holds, in a few words (ArvEstimate.lowBecause). */
export function lowWords(arv: Pick<ArvEstimate, "comps" | "spreadPct" | "criteriaUsed" | "lowBecause">): string[] {
  const { comps, spreadPct, criteriaUsed } = arv;
  const word: Record<LowReason, string> = {
    few: comps.length === 1 ? "only 1 comparable sale" : `only ${comps.length} comparable sales`,
    apart: `comparable sales are ${Math.round(spreadPct * 100)}% apart in price`,
    // What the search had to do, not where each sale lies: the ones found may all be near.
    wide: `comparable sales looked for as far as ${miles(criteriaUsed.radiusMiles)} away and ${criteriaUsed.months} months back`,
  };
  return (arv.lowBecause ?? []).map((r) => word[r]);
}

/** The one short reason beside the level: for High and Medium what the value rests on, for Low what makes it weak. */
export function confidenceReason(arv: Pick<ArvEstimate, "confidence" | "comps" | "spreadPct" | "criteriaUsed" | "lowBecause">): string {
  if (arv.confidence === "LOW") {
    const why = lowWords(arv);
    if (why.length) return why.join(", ");
  }
  const n = arv.comps.length;
  return `${n} sold home${n === 1 ? "" : "s"} within ${miles(arv.criteriaUsed.radiusMiles)} in the last ${arv.criteriaUsed.months} months`;
}

export interface ConfidenceSaid {
  level: Level;
  /** "Medium confidence" */
  label: string;
  reason: string;
  /** The resale range, when there is one: its low end, its middle (the value itself) and its high end. */
  range: { low: number; middle: number; high: number } | null;
  /**
   * The block's ceiling caps the value, and the range with it: how far apart the comparable sales lie (a reason for
   * Low) is measured before that cap, so a capped range is said to be capped.
   */
  capped: boolean;
}

/** What a result says of its resale value's confidence. Null where there are no comparable sales to speak of. */
export function confidenceSaid(arv: ArvEstimate): ConfidenceSaid | null {
  if (!arv.comps || arv.comps.length === 0 || !Number.isFinite(arv.point)) return null;
  const level = levelOf(arv);
  return {
    level,
    label: `${level} confidence`,
    reason: confidenceReason(arv),
    range: Number.isFinite(arv.low) && Number.isFinite(arv.high) ? { low: arv.low, middle: arv.point, high: arv.high } : null,
    capped: !!arv.cappedByCeiling,
  };
}
