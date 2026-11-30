import type { ArvEstimate, CompResult, FinderRepair, GateReason, Report } from "./types";
import { weightedMedian, weightedPercentile } from "./math";
import { fmt, wholeOffer } from "./deal";
import { weakComps } from "./confidence";
import { keptNoPhotos } from "./no-photos-mark";

/**
 * What stands where the deal math says GO (2026-11-30, the owner's decision "Confidence per house").
 *
 * The deal math answers one question: do the numbers work. Until 2026-11-30 no result on real sold prices was given a
 * GO at all, because the method that turns sold prices into a resale value has not been measured against completed
 * flips (a box, "What would make this a GO", listed that for every house alike). The owner had it removed: what a
 * result says now is how solid ITS OWN comparable sales are (lib/engine/confidence.ts).
 *
 *   - High or Medium confidence: the verdict is the numbers' own. GO is GO.
 *   - Low confidence: the deal is worked from the low end of the resale range (evaluate.ts, carefulResale), and where
 *     its numbers still say GO the verdict is CHECK THE COMPS, with the reason that holds (few comparable sales, prices
 *     far apart, sales found only far away or long ago). Never a GO, and never the middle of the range.
 *   - No sold prices, the person's own resale value: there are no comps, so no confidence. The verdict is the numbers'
 *     own, said as theirs: where they say GO it is WORKS ("Works by your resale value"), never a bare GO.
 *   - Deal Studio, a resale typed above the house's fully renovated value: CHECK FIRST, as before.
 *   - No photos read (Report.noPhotos: a deal finder home whose photos could not be had, worked on the person's repair
 *     choice): CHECK FIRST, whatever the comparable sales, and on the person's own resale value too. Never a GO.
 *
 * TIGHT and PASS stand as they are: both already tell the reader not to offer at this price.
 *
 * Not applied to demo results (a deployment with no data provider). Those are made up from end to end and say so in
 * the verdict itself.
 */
export interface GateContext {
  /** What the price is called in the sentence: "asking" (the default), or "your price" when the person changed it. */
  price?: string;
  /** Kept so callers written before 2026-11-30 still compile: an area's accuracy test no longer decides a verdict. */
  areaTested?: boolean;
}

/** Why no figure worked on a resale value the person entered is a GO (own-resale.ts gives the same words). */
export const OWN_RESALE_REASON: GateReason = {
  code: "OWN_RESALE",
  message: "The resale value is the one you entered: RenoFlip found no sold prices for this house to check it against.",
  clears: "Recent sales of renovated homes like this one nearby, or a broker's opinion of the resale value.",
};

/** Why a resale value is low-confidence, each reason that holds, in words (ArvEstimate.lowBecause). Empty when none is kept. */
export function lowConfidenceWhy(arv: Pick<ArvEstimate, "comps" | "spreadPct" | "criteriaUsed" | "lowBecause">): string[] {
  const { comps, spreadPct, criteriaUsed } = arv;
  return (arv.lowBecause ?? []).map((reason) =>
    reason === "few"
      ? comps.length === 1
        ? "there is only one comparable sale"
        : `there are only ${comps.length} comparable sales`
      : reason === "apart"
        ? `the comparable sales' adjusted prices lie ${Math.round(spreadPct * 100)}% apart`
        : `comparable sales had to be looked for as far as ${criteriaUsed.radiusMiles} mile${criteriaUsed.radiusMiles === 1 ? "" : "s"} away and ${criteriaUsed.months} months back`,
  );
}

const REPAIR_WORDS: Record<FinderRepair, string> = { light: "light", medium: "medium", heavy: "heavy" };

/** Why a result no photos were read for is not a GO: the work is the person's repair choice, not what the house needs. */
export function noPhotosReason(repair: FinderRepair): GateReason {
  return {
    code: "NO_PHOTOS",
    message: `No photos were read, so the work is your ${REPAIR_WORDS[repair]} repair choice from the deal finder, not what the house needs.`,
    clears: "The listing's photos: add them and run the analysis again.",
  };
}

/**
 * The no-photos reason, where the report says no photos were read for it (Report.noPhotos); else none. A mark of any
 * shape counts (no-photos-mark.ts keptNoPhotos): a mark that is there never lets the result be a GO.
 */
export function photoReasons(report: Pick<Report, "noPhotos"> & { subject?: { condition?: unknown } } | null | undefined): GateReason[] {
  const mark = keptNoPhotos(report?.noPhotos, report?.subject?.condition);
  return mark ? [noPhotosReason(mark.repair)] : [];
}

/** The reason a GO is not stored where the report's comparable sales are not solid by its own figures. */
const NOT_SHOWN_SOLID: GateReason = { code: "LOW_CONFIDENCE", message: "The resale value is low-confidence.", clears: "A broker's opinion of the resale value, or more recent sales of homes like this one nearby." };

/** The reason a saved result whose seal did not check out (lib/deals.ts reportToStore) is never a GO. */
export const NOT_SEALED_REASON: GateReason = {
  code: "NOT_SEALED",
  message: "This result could not be checked against the analysis RenoFlip ran when it was saved, so its comparable sales are not taken as solid.",
  clears: "A new analysis of the same house.",
};

/**
 * Why a GO is not given on this result's comparable sales: that they are weak, said as what makes them so; or, on a
 * saved result, that they could not be confirmed when it was saved (ArvEstimate.unconfirmed). Each reason once.
 */
export function gateReasons(report: Report, ctx: GateContext = {}): GateReason[] {
  void ctx;
  // No photos read: whatever the comparable sales say, the work is a guess (said last, after what the sales say).
  const photos = photoReasons(report);
  // The person's own resale value (own-resale.ts): there are no comparable sales to be weak. Its GO is worded apart (withGate).
  if (report.deal.resaleBasis === "own") return photos;
  const mark = report.arv?.unconfirmed;
  const unconfirmed = mark === "seal" ? [NOT_SEALED_REASON] : mark === "comps" ? [NOT_SHOWN_SOLID] : [];
  // The one rule for weak comparable sales (confidence.ts weakComps): Find deals' "Check the comps" is the same one.
  // No photos read is a reason beside it, never in its place.
  if (!weakComps(report.arv)) return [...unconfirmed, ...photos];
  const why = lowConfidenceWhy(report.arv);
  return [
    {
      code: "LOW_CONFIDENCE",
      message: why.length ? `The resale value is low-confidence: ${why.join(", and ")}.` : "The resale value is low-confidence.",
      clears: "A broker's opinion of the resale value, or more recent sales of homes like this one nearby.",
    },
    ...unconfirmed.filter((r) => r.code !== "LOW_CONFIDENCE"),
    ...photos,
  ];
}

/**
 * The report with what stands in for its GO, where something does (see the top of the file). The deal's numbers are
 * untouched; only the verdict, the sentence beside it and the first line of the narrative change, and `deal.withheld`
 * says why.
 */
export function withGate(report: Report, ctx: GateContext = {}): Report {
  if (report?.deal?.verdict !== "GO") return report;
  if (report.deal.resaleBasis === "own") return worksByOwnResale(report, ctx.price);
  return withReasons(report, gateReasons(report, ctx), ctx.price);
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * Whether a report's comparable sales are solid BY THEIR OWN FIGURES, worked out again here rather than read from what
 * the report says of itself (the Medium rule of lib/engine/arv.ts confidenceFor, which High is stricter than):
 *   - the search went no wider than its third step: within a mile and a year (REAL_SALES_TIERS);
 *   - five or more comparable sales, each with the figures the engine gave it (a sale with a price, its distance and
 *     age inside that search, a time-adjusted and an adjusted price, a weight), and each sale once (no id, and no
 *     address, twice);
 *   - their adjusted prices, by weight, within 18% of each other (the 20th to the 80th percentile, as a share of the
 *     weighted median), computed from those prices;
 *   - the value the report states is the one those prices give, and the deal is not worked on more than that.
 * Anything that does not read is not solid.
 */
export function solidByItsOwnFigures(report: Report): boolean {
  const arv = report?.arv as Partial<ArvEstimate> | undefined;
  const deal = report?.deal as Partial<Report["deal"]> | undefined;
  if (!arv || typeof arv !== "object" || !deal || typeof deal !== "object") return false;
  const c = arv.criteriaUsed as Partial<ArvEstimate["criteriaUsed"]> | undefined;
  if (!c || !finite(c.radiusMiles) || !finite(c.months) || c.radiusMiles > 1 || c.months > 12) return false;
  const comps = arv.comps as unknown[] | undefined;
  if (!Array.isArray(comps) || comps.length < 5) return false;
  const readable = comps.every((x) => {
    const comp = x as Partial<CompResult> | null;
    if (!comp || typeof comp !== "object" || !comp.sale || typeof comp.sale !== "object") return false;
    return finite(comp.sale.price) && comp.sale.price > 0 && finite(comp.adjustedPrice) && comp.adjustedPrice > 0 && finite(comp.timeAdjustedPrice) && comp.timeAdjustedPrice > 0 && finite(comp.weight) && comp.weight >= 0 && finite(comp.distanceMiles) && comp.distanceMiles >= 0 && comp.distanceMiles <= c.radiusMiles! + 1e-9 && finite(comp.monthsAgo) && comp.monthsAgo >= 0 && comp.monthsAgo <= c.months! + 1e-9;
  });
  if (!readable) return false;
  // Each sale once: no id twice, and (where the records give one) no address twice.
  const ids = (comps as CompResult[]).map((x) => String(x.sale.id));
  const addresses = (comps as CompResult[]).map((x) => x.sale.address).filter((a): a is string => typeof a === "string" && a.trim() !== "").map((a) => a.trim().toLowerCase());
  if (new Set(ids).size !== ids.length || new Set(addresses).size !== addresses.length) return false;
  const weighted = (comps as CompResult[]).map((x) => ({ value: x.adjustedPrice, weight: x.weight }));
  const middle = weightedMedian(weighted);
  const spread = (weightedPercentile(weighted, 0.8) - weightedPercentile(weighted, 0.2)) / middle;
  if (!(middle > 0) || !(spread < 0.18)) return false;
  if (!finite(arv.compBased) || Math.abs(arv.compBased - middle) > 0.5) return false;
  return finite(deal.arv) && deal.arv <= middle + 0.5;
}

/** A GO that may not be stored as one (lib/deals.ts reportToStore: its seal does not check out): CHECK THE COMPS. */
export const notStoredAsGo = (report: Report): Report => withReasons(report, [NOT_SEALED_REASON]);

/**
 * A result on real sold prices about to be STORED, with its comparable sales marked where they cannot be confirmed
 * (ArvEstimate.unconfirmed), whatever its verdict: any result whose stated confidence would allow a GO (anything but
 * Low) is marked "seal" where the analysis' seal on it did not check out for the person (`sealed` false), and "comps"
 * where it did but its comparable sales are not solid by their own figures (solidByItsOwnFigures). A mark the browser
 * sent is never kept: it is worked out here. A Low result (never a GO), or one on the person's own resale value, is
 * not marked. The mark is what keeps such a deal from a GO when it is worked again: in Deal Studio, in a scenario kept
 * with it, and on Home (gateReasons reads it).
 */
export function confirmedToStore(report: Report, sealed: boolean): Report {
  const arv = report?.arv as (ArvEstimate & { unconfirmed?: unknown }) | undefined;
  if (!arv || typeof arv !== "object" || !report.deal || report.deal.resaleBasis === "own") return report;
  const { unconfirmed: _sent, ...rest } = arv;
  void _sent;
  if (rest.confidence === "LOW") return { ...report, arv: rest };
  const unconfirmed = !sealed ? "seal" : solidByItsOwnFigures(report) ? null : "comps";
  return { ...report, arv: unconfirmed ? { ...rest, unconfirmed } : rest };
}

/**
 * A result on real sold prices as it may be STORED (app/app/deals/actions.ts): through the gate again, on the copy the
 * browser sent back. A GO is kept only where the report's comparable sales are solid by their own figures, worked out
 * again here (solidByItsOwnFigures): not by what the report says of its confidence. Where a check fails the result is
 * stored as CHECK THE COMPS, never as a GO. A report with no deal to read is handed back as it is: the caller refuses
 * it (lib/deals.ts dealReport reads the shape first).
 */
export function gatedToStore(report: Report, price?: string): Report {
  if (!report?.deal || typeof report.deal !== "object") return report;
  if (report.deal.verdict !== "GO" || report.deal.resaleBasis === "own") return withGate(report, { price });
  const arv = report.arv as Partial<ArvEstimate> | undefined;
  // Weak by its own word: the gate's own reasons, as the analysis gave them. Marked unconfirmed when it was stored
  // (confirmedToStore): that reason.
  if (arv && arv.confidence === "LOW" && Array.isArray(arv.comps) && arv.criteriaUsed) return withGate(report, { price });
  if (arv && (arv.unconfirmed === "seal" || arv.unconfirmed === "comps")) return withGate(report, { price });
  // Solid comparable sales: a GO, unless no photos were read for it.
  if (solidByItsOwnFigures(report)) return withReasons(report, photoReasons(report), price);
  return withReasons(report, [NOT_SHOWN_SOLID, ...photoReasons(report)], price);
}

/** What a deal saved before 28 November says in place of its old reason (an area's accuracy test, said on no result now). */
export const SAVED_BEFORE_REASON: GateReason = {
  code: "SAVED_BEFORE",
  message: "Worked out before 28 November, on the fully renovated value; analyse the house again for today's rule.",
  clears: "A new analysis of the same house.",
};

/**
 * A report saved before 2026-11-30, read today. Until then no result on real sold prices was a GO: where the numbers
 * said GO it was stored as CHECK FIRST, for the reason that no area had passed an accuracy test (AREA_UNTESTED), with
 * a sentence saying so. That reason decides nothing any more and is said on no result, so:
 *   - a report worked on today's resale basis (`deal.resaleBasis`, kept since 2026-11-28) is put through today's gate
 *     on its saved numbers: GO where its comparable sales are solid by their own figures, CHECK THE COMPS where they
 *     are weak (a deal saved then was worked from the middle of the range, and nothing here claims otherwise);
 *   - an older one (saved before 28 November, when the deal was worked on the fully renovated value, not on what the
 *     plan reaches) keeps its CHECK FIRST, and says only that it was worked out before then and to analyse the house
 *     again; weak comparable sales stay among its reasons.
 * A resale typed above the fully renovated value keeps its CHECK FIRST as it is.
 */
export function regated(report: Report): Report {
  const held = report?.deal?.withheld;
  if (report?.deal?.verdict !== "CHECK FIRST" || !Array.isArray(held) || !held.some((r) => r?.code === "AREA_UNTESTED") || held.some((r) => r?.code === "RESALE_ABOVE_FULL")) return report;
  if (!report.deal.resaleBasis) {
    // Kept as CHECK FIRST, through the one function every verdict that is not a GO is worded by (withReasons), so a live
    // deal at its own inputs in Deal Studio says the same (lib/engine/studio.ts liveReport carries the reason on).
    const Before = /: your price is \$/.test(report.deal.decidingFactor ?? "") ? "your price" : undefined;
    const { withheld: _was, ...asGo } = report.deal;
    void _was;
    return withReasons({ ...report, deal: { ...asGo, verdict: "GO" } }, [...held.filter((r) => r?.code !== "AREA_UNTESTED"), SAVED_BEFORE_REASON], Before);
  }
  const { withheld: _held, ...deal } = report.deal;
  void _held;
  // The sentence the deal math gave before it was gated (lib/engine/deal.ts), with the price called what it was called.
  const Price = /: your price is \$/.test(deal.decidingFactor) ? "Your price" : "Asking";
  const decidingFactor = `${Price} is $${fmt(wholeOffer(deal.maxAllowableOffer) - Math.round(deal.purchasePrice))} under your max offer and the deal survives resale -10% with rehab +20%.`;
  const narrative = Array.isArray(report.narrative) ? [`VERDICT: GO. ${decidingFactor}`, ...(Array.isArray(report.narrative) ? report.narrative.slice(1) : [])] : report.narrative;
  return gatedToStore({ ...report, deal: { ...deal, verdict: "GO", decidingFactor }, narrative }, Price === "Asking" ? undefined : "your price");
}

/** A GO on the resale value the person entered: the numbers work by their number, and it is said as that. */
export function worksByOwnResale(report: Report, price?: string): Report {
  if (report.deal.verdict !== "GO") return report;
  // No photos read: by the person's own value AND on a repair they guessed, it is CHECK FIRST, never WORKS.
  const photos = photoReasons(report);
  if (photos.length) return withReasons(report, [OWN_RESALE_REASON, ...photos], price);
  const { deal } = report;
  const decidingFactor = `By your resale value the numbers work at this price: ${price ?? "asking"} is $${fmt(wholeOffer(deal.maxAllowableOffer) - Math.round(deal.purchasePrice))} under the max offer, and the deal survives resale -10% with rehab +20%. RenoFlip found no sold prices for this house to check that value against.`;
  return { ...report, deal: { ...deal, verdict: "WORKS", decidingFactor, withheld: [OWN_RESALE_REASON] }, narrative: [`VERDICT: WORKS BY YOUR RESALE VALUE. ${decidingFactor}`, ...(Array.isArray(report.narrative) ? report.narrative.slice(1) : [])] };
}

/**
 * Deal Studio (2026-11-28): a resale the person typed above the fully renovated value. No GO rests on it, on demo
 * numbers either: what the comparable sales give the house fully renovated is the most the analysis stands behind.
 */
export function resaleAboveFullReason(typed: number, full: number): GateReason {
  return {
    code: "RESALE_ABOVE_FULL",
    message: `The resale you typed, $${fmt(typed)}, is above this house's fully renovated value from the comparable sales, $${fmt(full)}.`,
    clears: "Sales of renovated homes like this one nearby that support it, or a broker's opinion of the resale value; or a resale at or under the fully renovated value.",
  };
}

/** The verdict that stands in for a GO for these reasons: CHECK FIRST for any but weak or unconfirmed comparable sales. */
export function gatedVerdict(reasons: GateReason[]): "CHECK FIRST" | "CHECK THE COMPS" {
  return reasons.some((r) => r.code === "RESALE_ABOVE_FULL" || r.code === "AREA_UNTESTED" || r.code === "SAVED_BEFORE" || r.code === "NO_PHOTOS") ? "CHECK FIRST" : "CHECK THE COMPS";
}

/**
 * The report with what stands in for its GO for the given reasons (none: the report as it is). `price`: as
 * GateContext.price. A resale typed above the fully renovated value makes it CHECK FIRST; weak comparable sales alone,
 * CHECK THE COMPS.
 */
export function withReasons(report: Report, reasons: GateReason[], price?: string): Report {
  if (report.deal.verdict !== "GO" || reasons.length === 0) return report;
  const { deal } = report;
  const verdict = gatedVerdict(reasons);
  // A deal saved before 28 November says that, and to analyse the house again; weak comps among its reasons, those too.
  const saved = reasons.find((r) => r.code === "SAVED_BEFORE");
  const rest = reasons.filter((r) => r.code !== "SAVED_BEFORE");
  // The reasons as one sentence: each without its full stop, the later ones without their capital.
  const why = rest.map((r, i) => (i === 0 ? r.message : r.message[0].toLowerCase() + r.message.slice(1)).replace(/\.$/, "")).join("; and ");
  const works = `The numbers work at this price${deal.careful ? ", worked from the low end of the resale range" : ""}: ${price ?? "asking"} is $${fmt(wholeOffer(deal.maxAllowableOffer) - Math.round(deal.purchasePrice))} under the max offer, and the deal survives resale -10% with rehab +20%.`;
  // Weak comparable sales alone: what makes them weak, said after one colon (not "…is low-confidence: …" inside another).
  const weak = why.replace(/^The resale value is low-confidence: /, "");
  const checkComps = weak ? ` Check the comps before you offer: ${weak[0].toLowerCase()}${weak.slice(1)}.` : "";
  const decidingFactor = saved
    ? `${works} ${saved.message}${rest.length && rest.every((r) => r.code === "LOW_CONFIDENCE" || r.code === "NOT_SEALED") ? checkComps : rest.length ? ` It is not a GO yet: ${why}.` : ""}`
    : verdict === "CHECK THE COMPS"
      ? `${works}${checkComps}`
      : `${works} It is not a GO yet: ${why}.`;
  return {
    ...report,
    deal: { ...deal, verdict, decidingFactor, withheld: reasons },
    narrative: [`VERDICT: ${verdict}. ${decidingFactor}`, ...(Array.isArray(report.narrative) ? report.narrative.slice(1) : [])],
  };
}
