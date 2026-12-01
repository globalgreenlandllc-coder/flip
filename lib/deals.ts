import type { ZipSignals } from "@/lib/data/zip-stats";
import { confirmedToStore, gateReasons, gatedToStore, gatedVerdict, notStoredAsGo, regated } from "@/lib/engine/gate";
import { evaluateDeal } from "@/lib/engine/deal";
import { keptNoPhotos } from "@/lib/engine/no-photos-mark";
import type { Report } from "@/lib/engine/types";
import type { RenovationPlan } from "@/lib/engine/renovation";
import { isOwnNumbers, ownPlan, ownResaleReport, readNoSalesBase, validOwnResale, type NoSalesBase } from "@/lib/engine/own-resale";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { ListingInfo } from "@/lib/listing/fetch-listing";
import type { SubjectSources } from "@/lib/listing/subject";
import type { DataSource } from "@/lib/data/house-data";
import type { StoredScenario } from "@/lib/api/scenario";
import type { PictureRef } from "@/lib/api/pictures";
import type { PhotoSource } from "@/lib/pictures/listing-photo";

/** Everything needed to re-render a saved deal. Stored as JSON. */
export interface DealPayload {
  /**
   * The result. Absent on a deal with no sold prices behind it (`noSales`): its report is worked out from `noSales.base`
   * and `ownResale` whenever it is shown (dealReport below), never stored, so it cannot go stale or be sent in by a browser.
   */
  report?: Report;
  /**
   * No sold prices could be had for the house (2026-11-30, lib/engine/own-resale.ts): why, and everything the result
   * holds that needs no sale. With it, `provider` is "none".
   */
  noSales?: { why?: { code: string; message: string } | null; base: NoSalesBase };
  /** With `noSales`: the resale value the person entered. Absent: none yet, and the deal has no offer, profit or verdict. */
  ownResale?: number | null;
  plan?: RenovationPlan;
  assessment?: PhotoAssessment;
  listing?: ListingInfo | null;
  /** The zip code's market statistics as the analysis read them, for where to open (lib/data/zip-stats.ts). Absent: none. */
  zipMarket?: ZipSignals | null;
  /** Where the market data behind the numbers came from, as the API reported it ("synthetic" = demo, "rentcast" = real sold prices, "none" = no sold prices: the person's own resale value). */
  provider?: string;
  /** For a result built on real records: which record, how many sold homes, how fresh. */
  data?: DataSource;
  /** Where each fact about the house came from: the listing, the caller, or the provider's record. */
  subjectSources?: SubjectSources;
  /**
   * The person's Deal Studio scenario (2026-11-28): their price, timeline, target and assumptions, with the numbers the
   * server worked out from them (lib/api/scenario.ts). Absent: the deal is shown as analysed. The Deal row's columns
   * always hold the analysis' numbers.
   */
  scenario?: StoredScenario;
  /**
   * The AI before/after pictures made for this deal's rooms (2026-11-28): which room, renovated or staged, the work it
   * shows. The pictures and the photos they were made from are kept privately in storage (lib/pictures/storage.ts) and
   * read back through /api/v1/pictures; none of their image data is in the payload.
   */
  pictures?: PictureRef[];
  /**
   * Where each photo the analysis read came from, in the reading's numbering (lib/pictures/listing-photo.ts,
   * 2026-11-29): an upload's place, or a listing photo's address. Addresses only: no image, and no signature (the deal
   * page signs them again for its owner). Absent on deals saved before it: their rooms show no listing photo.
   */
  photoSources?: PhotoSource[];
  /**
   * The analysis' seal on a result worked out from real sold prices (lib/api/result-seal.ts): sent back with the
   * result when it is saved, checked there for this person, and not kept.
   */
  seal?: string;
  /**
   * The analysis result this deal was saved from (lib/pictures/result-id.ts, 2026-11-30): the deal's pictures are of
   * it, and a picture of another result is never added to it. Absent on deals saved before it.
   */
  resultId?: string;
}

/**
 * The deal's figures as kept in the Deal table's columns. `arv` is the resale the deal was worked out on (after the
 * plan for an analysis, fully renovated for Quick numbers: report.deal.arv), so a card's margin is the result page's
 * margin. Null when the report does not hold a usable deal. Rows saved before 2026-11-28 hold the fully renovated
 * value there, which was then also the value their deal used.
 */
export function dealColumns(report: Report | undefined | null): { askingPrice: number; verdict: string; arv: number; maxOffer: number; profit: number } | null {
  const deal = report?.deal;
  if (!deal) return null;
  const cols = { askingPrice: deal.purchasePrice, verdict: deal.verdict, arv: deal.arv, maxOffer: deal.maxAllowableOffer, profit: deal.profit };
  if (!["GO", "TIGHT", "PASS", "CHECK THE COMPS", "WORKS", "CHECK FIRST"].includes(cols.verdict)) return null;
  if (![cols.askingPrice, cols.arv, cols.maxOffer, cols.profit].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return cols;
}

/**
 * A deal as it is worked: its own report and plan, or, for one with no sold prices behind it, the report worked from
 * its base on the resale value the person entered (none yet: a report with no value, lib/engine/own-resale.ts
 * needsResale) and the plan with no value side. Null when the payload holds neither a report nor a base that reads.
 */
export function dealReport(payload: DealPayload | null | undefined): { report: Report; plan: RenovationPlan | undefined; own: { base: NoSalesBase; resale: number | null; why?: string; quick: boolean } | null } | null {
  if (!payload) return null;
  if (payload.noSales) {
    const base = readNoSalesBase(payload.noSales.base);
    if (!base) return null;
    const resale = validOwnResale(payload.ownResale) ? payload.ownResale : null;
    const why = typeof payload.noSales.why?.message === "string" ? payload.noSales.why.message.slice(0, 1_000) : undefined;
    return { report: ownResaleReport(base, resale), plan: payload.plan && resale !== null ? ownPlan(payload.plan, resale) : payload.plan, own: { base, resale, why, quick: isOwnNumbers(base) } };
  }
  // A report saved before 2026-11-30 under the rule that no result on real sold prices was a GO reads by today's
  // rule (lib/engine/gate.ts regated); any other is the report as saved. A report that does not read as one (no deal
  // with its figures, no value part) is none: whoever sent it gets a plain refusal, not an error.
  return readsAsReport(payload.report) ? { report: regated(payload.report), plan: payload.plan, own: null } : null;
}

/** The least a report must hold to be worked from: a deal with its figures and a verdict, and a value part. */
export function readsAsReport(report: unknown): report is Report {
  const r = report as Partial<Report> | null | undefined;
  if (!r || typeof r !== "object" || !r.deal || typeof r.deal !== "object" || !r.arv || typeof r.arv !== "object") return false;
  const d = r.deal;
  return typeof d.verdict === "string" && [d.purchasePrice, d.arv, d.maxAllowableOffer, d.profit].every((n) => typeof n === "number" && (Number.isFinite(n) || (d.resaleBasis === "own" && Number.isNaN(n))));
}

/**
 * The verdict a saved deal shows today, from its stored payload text: the report's, read by today's rule. Null when
 * the payload does not read. For the list of deals, whose `verdict` column was written when the deal was saved: a
 * deal saved on real sold prices before 2026-11-30 holds CHECK FIRST there where today it is a GO or CHECK THE COMPS.
 */
export function verdictToday(payloadText: string): string | null {
  try {
    const payload = JSON.parse(payloadText) as DealPayload;
    const verdict = payload?.report ? regated(payload.report).deal?.verdict : null;
    return typeof verdict === "string" ? verdict : null;
  } catch {
    return null;
  }
}

/** The most deals one person can keep. A ceiling on the table, far above what a person saves by hand. */
export const MAX_SAVED_DEALS = 500;

export function dealTitle(payload: DealPayload): string {
  const s = payload.report?.subject ?? payload.noSales?.base.subject;
  if (!s) return payload.listing?.address ?? "A deal";
  // Quick numbers on the person's own figures is about no house.
  if (payload.noSales && isOwnNumbers(payload.noSales.base)) return payload.listing?.address ?? "Your own numbers";
  return payload.listing?.address ?? payload.data?.record.address ?? [`${s.sqft.toLocaleString()} sqft`, [s.beds === null ? "" : `${s.beds} bd`, s.baths === null ? "" : `${s.baths} ba`].filter(Boolean).join(" / "), s.submarket].filter(Boolean).join(" · ");
}

/** The plain message a save is refused with when a result does not hold together. */
export const NOT_SAVED = "That result could not be saved: its numbers do not add up as sent. Run the analysis again.";

const GATED_GO = new Set(["CHECK THE COMPS", "WORKS", "CHECK FIRST"]);
const finiteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * Whether a deal's figures are the engine's own for its resale, price and terms, worked out again here
 * (lib/engine/deal.ts evaluateDeal, the function every deal is made with): the verdict the numbers give (a verdict
 * that stands where the numbers say GO, such as CHECK THE COMPS, counts as GO), the profit and the most to offer within
 * a dollar. A deal that keeps no terms, or terms that do not read, does not hold.
 */
export function dealHoldsTogether(deal: Report["deal"] | null | undefined): boolean {
  if (!deal || typeof deal !== "object") return false;
  const t = deal.terms;
  if (!t || typeof t !== "object" || !t.financing || typeof t.financing !== "object") return false;
  const numbers = [deal.arv, deal.purchasePrice, deal.profit, deal.maxAllowableOffer, t.rehab, t.hiddenRiskReserve, t.holdingMonths, t.monthlyHolding, t.financing.rate, t.financing.ltc, t.financing.points, t.closingBuyPct, t.closingSellPct, t.targetProfit];
  if (!numbers.every(finiteNumber) || !(deal.arv > 0)) return false;
  const again = evaluateDeal(deal.arv, { ...t, financing: { ...t.financing }, askingPrice: deal.purchasePrice });
  const said = GATED_GO.has(deal.verdict) ? "GO" : deal.verdict;
  return again.verdict === said && Math.abs(again.profit - deal.profit) <= 1 && Math.abs(again.maxAllowableOffer - deal.maxAllowableOffer) <= 1;
}

/**
 * A result as it may be stored (app/app/deals/actions.ts saveDeal), decided on the server from the copy the browser
 * sent back:
 *   - its deal must hold together (dealHoldsTogether): otherwise the save is refused with a plain message;
 *   - on real sold prices (`real`), whatever its verdict, a result whose stated confidence would allow a GO is marked
 *     where its comparable sales cannot be confirmed: the analysis' seal on it does not check out for this person
 *     (`sealed`, lib/api/result-seal.ts), or they are not solid by their own figures (lib/engine/gate.ts
 *     confirmedToStore). Then the gate runs again on it (gatedToStore): a GO is kept only where neither holds;
 *     otherwise it is stored as CHECK THE COMPS. The mark stays with the stored result, so the deal is never a GO
 *     when it is worked again either (Deal Studio, a scenario kept with it, Home).
 * A demo, or a result the person's own resale value is worked on (made here, never sent), is stored as it is.
 */
export function reportToStore(sent: Report, opts: { real: boolean; sealed: boolean }): { ok: true; report: Report } | { ok: false; error: string } {
  if (!dealHoldsTogether(sent?.deal)) return { ok: false, error: NOT_SAVED };
  // The no-photos mark is kept only as one of the finder's three repairs; a mark of any other shape is kept as a valid
  // one, never dropped (lib/engine/no-photos-mark.ts): it is what keeps the result from a GO.
  const report = withKeptNoPhotos(sent);
  if (!opts.real) return { ok: true, report };
  const gated = gatedToStore(confirmedToStore(report, opts.sealed));
  return { ok: true, report: gated.deal.verdict === "GO" && !opts.sealed ? notStoredAsGo(gated) : gated };
}

/** The report with its no-photos mark as it may be kept: valid, or absent where there is none. */
function withKeptNoPhotos(report: Report): Report {
  if (!report || typeof report !== "object" || !("noPhotos" in report)) return report;
  const { noPhotos: sentMark, ...rest } = report;
  const mark = keptNoPhotos(sentMark, report.subject?.condition);
  return mark ? { ...rest, noPhotos: mark } : rest;
}

/** Why a scenario's own numbers came to CHECK FIRST, where that is known. */
export type ScenarioCheckWhy = "resale-above-full" | "saved-before" | null;

/**
 * The verdict a saved deal's scenario comes to today, from the payload: the one its snapshot keeps, except a CHECK
 * FIRST, whose reason the snapshot does not keep. Today a scenario's numbers come to CHECK FIRST for two reasons only:
 * a resale the person typed above the house's fully renovated value, or a deal saved before 28 November (lib/engine/
 * gate.ts regated). A CHECK FIRST with neither was the old rule's (until 2026-11-30 no result on real sold prices was
 * a GO): it reads by today's rule, GO where the deal's comparable sales are solid and CHECK THE COMPS where they are
 * weak. Where the payload does not read, it stays CHECK FIRST with no reason known.
 */
export function scenarioVerdictToday(payload: DealPayload | null | undefined): { verdict: string | null; why: ScenarioCheckWhy } {
  const snap = (payload?.scenario as { snapshot?: { verdict?: unknown } } | undefined)?.snapshot?.verdict;
  const verdict = typeof snap === "string" ? snap : null;
  if (verdict !== "CHECK FIRST") return { verdict, why: null };
  const worked = (() => {
    try {
      return dealReport(payload);
    } catch {
      return null;
    }
  })();
  if (!worked || worked.own) return { verdict, why: null };
  const resale = (payload?.scenario as { advisor?: { resale?: { basis?: unknown; value?: unknown } } } | undefined)?.advisor?.resale;
  const full = worked.report.deal.fullyRenovated;
  if (resale?.basis === "mine" && typeof resale.value === "number" && typeof full === "number" && resale.value > full + 0.5) return { verdict, why: "resale-above-full" };
  if ((worked.report.deal.withheld ?? []).some((r) => r?.code === "SAVED_BEFORE")) return { verdict, why: "saved-before" };
  // Weak comparable sales, ones not confirmed when the deal was saved, or no photos read (lib/engine/gate.ts
  // gateReasons): never a GO.
  const reasons = gateReasons(worked.report);
  return { verdict: reasons.length ? gatedVerdict(reasons) : "GO", why: null };
}
