/**
 * The result's deal line, alive (2026-12-01, the owner's "more interactive and nice and wow effect"): the offer moved
 * along a track, and three views of the same deal: as planned, on the downside, and held one month longer.
 *
 * Nothing here works out a profit. Every figure is the engine's own, picked and labelled:
 *  - as planned: the deal itself (lib/engine/deal.ts evaluateDeal, or Deal Studio's live deal);
 *  - the downside: the worst cell of the deal's own stress grid (evaluateDeal's sensitivity: the resale lower and the
 *    work over, the loan sized on what was expected), which is the deal's worstCaseProfit;
 *  - one month longer: Deal Studio's own (lib/engine/studio.ts liveNumbers oneMoreMonth, and downsideWithMonth for how
 *    it holds on the downside).
 * The offer track moves only the price, through Deal Studio's own state: the line shows whatever the engine works out
 * at that price, so it reconciles with Deal Studio by being the same thing.
 *
 * Pure: no React, no network.
 */
import type { DealResult } from "./types";
import type { LiveNumbers } from "./studio";
import { dealStanding, type Standing } from "./deal-line";

/** The range the offer can be moved over: from about half the analysed price to 10% above it, in $1,000 steps. */
export interface OfferTrack {
  min: number;
  max: number;
  step: number;
}

export const OFFER_STEP = 1_000;

/** The track for an analysed price. Null where there is no price to move from. */
export function offerTrack(analysedPrice: number): OfferTrack | null {
  if (!Number.isFinite(analysedPrice) || !(analysedPrice > 0)) return null;
  // Worked in cents, so 10% above $420,000 is $462,000 and not a hair over it (which would round up to $463,000).
  const cents = Math.round(analysedPrice * 100);
  const min = Math.max(0, Math.floor(cents / 2 / (OFFER_STEP * 100)) * OFFER_STEP);
  const max = Math.max(min + OFFER_STEP, Math.ceil((cents * 11) / 10 / (OFFER_STEP * 100)) * OFFER_STEP);
  return { min, max, step: OFFER_STEP };
}

/** A price as the track takes it: to the nearest step, inside the track. */
export function snapOffer(price: number, track: OfferTrack): number {
  if (!Number.isFinite(price)) return track.min;
  const snapped = Math.round(price / track.step) * track.step;
  return Math.min(track.max, Math.max(track.min, snapped));
}

/** Where a price sits along the track, 0 (its start) to 1 (its end); null outside it. */
export function trackAt(price: number, track: OfferTrack): number | null {
  if (!Number.isFinite(price) || price < track.min || price > track.max) return null;
  return (price - track.min) / (track.max - track.min);
}

export type LineViewKey = "base" | "downside" | "month";

export interface LineView {
  key: LineViewKey;
  /** What the house sells for in this view. */
  resale: number;
  /** The renovation with its reserve in this view. */
  putIn: number;
  /** What the deal leaves in this view (the engine's own figure). */
  profit: number;
  /** Months to resale in this view, where the deal says them. */
  months: number | undefined;
  /** How far the resale and the work are moved from the plan, as fractions (the downside's cell). */
  shock?: { resale: number; work: number };
  /**
   * The buyer's own cash this view needs, where Deal Studio's live numbers give it: the plan's, the downside's (what
   * the work runs over is not lent), or with one more month (RF-04). Absent: not to be had for this view.
   */
  cash?: number;
  /** Where this view stands, by the one rule (lib/engine/deal-line.ts dealStanding). */
  standing: Standing;
}

type ToneFields = Pick<DealResult, "profit" | "targetProfit" | "purchasePrice" | "maxAllowableOffer" | "worstCaseProfit" | "verdict" | "withheld">;

/**
 * The worst cell of the deal's stress grid: the one its worstCaseProfit is. Ties go to the most stressed cell (the
 * resale lowest, then the work highest), so the view says the shocks the downside figure is quoted with.
 */
function worstCell(deal: Pick<DealResult, "sensitivity" | "worstCaseProfit">) {
  const cells = (deal.sensitivity ?? []).filter((c) => Number.isFinite(c.profit));
  if (!cells.length) return null;
  return cells.reduce((w, c) =>
    c.profit < w.profit - 0.005 || (Math.abs(c.profit - w.profit) <= 0.005 && (c.arvDeltaPct < w.arvDeltaPct || (c.arvDeltaPct === w.arvDeltaPct && c.rehabDeltaPct > w.rehabDeltaPct))) ? c : w,
  );
}

/**
 * One view of the deal. `months`: the months the deal is held (Deal Studio's, or the deal's terms'). `live`: Deal
 * Studio's numbers for this deal, which "one month longer" needs. Null when the view cannot be had (no stress grid on an
 * old deal; no live numbers for a deal that cannot be worked again).
 */
export function lineView(key: LineViewKey, deal: DealResult, months: number | undefined, live: LiveNumbers | null): LineView | null {
  const tone = (fields: Partial<ToneFields>) => dealStanding({ ...deal, ...fields });
  if (key === "base") {
    return { key, resale: deal.arv, putIn: deal.rehabWithReserve, profit: deal.profit, months, standing: tone({}), ...(live ? { cash: live.cashNeeded } : {}) };
  }
  if (key === "downside") {
    const cell = worstCell(deal);
    if (!cell) return null;
    // On the downside the downside is itself: the target and the colour are read on this profit.
    return {
      key,
      resale: deal.arv * (1 + cell.arvDeltaPct),
      putIn: deal.rehabWithReserve * (1 + cell.rehabDeltaPct),
      profit: cell.profit,
      months,
      shock: { resale: cell.arvDeltaPct, work: cell.rehabDeltaPct },
      standing: tone({ profit: cell.profit, worstCaseProfit: cell.profit }),
      // The live downside is the grid's own corner (resale 10% lower, work 20% higher): its cash, only where this is that cell.
      ...(live && Math.abs(cell.arvDeltaPct + 0.1) < 1e-9 && Math.abs(cell.rehabDeltaPct - 0.2) < 1e-9 ? { cash: live.cashOnDownside } : {}),
    };
  }
  if (!live || typeof months !== "number") return null;
  return {
    key,
    resale: deal.arv,
    putIn: deal.rehabWithReserve,
    profit: live.oneMoreMonth.profit,
    months: months + 1,
    standing: tone({ profit: live.oneMoreMonth.profit, worstCaseProfit: live.downsideWithMonth }),
    cash: live.cashWithMonth,
  };
}

/** What a view is, in a few words, for the chip's title and the line under the chips. */
export function viewWords(view: LineView): string {
  if (view.key === "base") return "As planned";
  if (view.key === "downside") {
    const s = view.shock ?? { resale: -0.1, work: 0.2 };
    const resale = Math.round(-s.resale * 100);
    const work = Math.round(s.work * 100);
    return `The downside: the resale ${resale}% lower, the work ${work}% higher`;
  }
  return `One month longer: ${view.months} month${view.months === 1 ? "" : "s"} of holding costs and loan interest`;
}
