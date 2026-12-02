/**
 * Deal Studio's export (2026-11-28): one deal as a JSON file the person downloads — the analysis' numbers, the
 * person's scenario and its numbers when they changed anything, the renovation plan line by line, the sold homes the
 * value rests on, and every honesty mark the screen shows (DEMO and ESTIMATE on a demo; what "est." means on real sold prices; that
 * the resale is the person's own where no sold prices were found; costs below the typical range).
 *
 * What it never holds: photos (the person's own or the listing's), the account, or anything the screen does not
 * show. The numbers are the screen's own: the scenario's come from the same liveNumbers() the Studio draws with.
 *
 * Pure: built in the browser from what the result already holds; nothing is sent anywhere.
 */
import { StateName } from "@/lib/engine/states";
import type { Report } from "@/lib/engine/types";
import { inTodaysWords } from "@/lib/engine/deal";
import { moneyWhose, type StudioInputs, type LiveNumbers } from "@/lib/engine/studio";
import type { AddOnLine, ApproachId, CostEdit, CostLine, ResaleBasis, ScopeMap } from "@/lib/engine/advisor";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { RenovationPlan } from "@/lib/engine/renovation";
import { DEMO_WARNING, NO_SALES_NOTE, UNTESTED_WARNING } from "@/lib/data/demo";
import { needsResale } from "@/lib/engine/own-resale";
import { verdictShort } from "@/lib/engine/verdict-words";
import { areaKind } from "@/lib/engine/rooms";
import { confidenceSaid } from "@/lib/engine/confidence";
import { AREA_TIME_ZONE } from "@/lib/area";
import { costsNote } from "@/lib/pricing/words";

export const EXPORT_FORMAT = "renoflip-deal";
export const EXPORT_VERSION = 1;

/** The scenario part, as the Studio holds it. */
export interface ExportScenario {
  inputs: StudioInputs;
  live: LiveNumbers;
  /** The scenario's deal as the screen shows it (studio.shown.deal): the live numbers with the gate applied (no GO
   *  on real sold prices) and the scope's notes (costs below the typical range). */
  shown: Report["deal"];
  advisor: null | {
    approach: ApproachId | null;
    choices: ScopeMap;
    crewPct: number;
    costs: CostEdit[];
    resale: { basis: ResaleBasis; value: number };
    lines: CostLine[];
    /** The optional jobs the person added to the budget (2026-11-30). */
    addons?: AddOnLine[];
    /** The resale the scenario is worked on rests on placeholder rates (an ESTIMATE). */
    estimate: boolean;
    /** "Scope changed: review the resale" is open on the screen. */
    reviewOpen: boolean;
  };
}

export interface ExportInput {
  title: string;
  /** The listing's link, when the deal has one. */
  source: string | null;
  report: Report;
  demo: boolean;
  /** Which DEMO wording the screen uses: a full analysis (photos read) or Quick numbers (no photos). */
  demoKind: "analysis" | "quick";
  untested: boolean;
  /** The analysis' own resale is an ESTIMATE (its plan leaves part of the house below par). */
  analysisEstimate: boolean;
  assessment?: PhotoAssessment | null;
  /** The analysis' renovation plan, when the result has one. */
  plan?: RenovationPlan | null;
  /** The person's scenario; null when they changed nothing or the deal cannot be changed. */
  scenario: ExportScenario | null;
  exportedAt: Date;
  /** The rooms' AI pictures made for this deal: which room, what they show. Never their image data. */
  pictures?: { room: string; mode: "renovate" | "stage"; work: string; madeAt: string }[];
  /**
   * No sold prices are behind the result (lib/engine/own-resale.ts): the resale value is the person's own, or null
   * while they have entered none (then the file holds the price and the renovation, and no figure that rests on a sale).
   */
  own?: { resale: number | null; why?: string; quick?: boolean } | null;
}

const pct = (n: number | null) => (n === null ? null : Math.round(n * 10000) / 100);

/**
 * A deal's figures. One with no resale value yet (no sold prices, and the person has entered none) holds the price and
 * what the work costs; every figure that rests on a sale, and the verdict, is null: there is none to give.
 */
function dealPart(deal: Report["deal"]) {
  const pending = needsResale(deal);
  const n = (v: number): number | null => (pending || !Number.isFinite(v) ? null : v);
  return {
    // The word the screen shows (lib/engine/verdict-words.ts: the deal math's PASS reads NO GO).
    verdict: pending ? null : verdictShort(deal.verdict),
    // Weak comparable sales: the resale is the low end of the range, and what it would otherwise have been worked
    // from (the range's middle, or what the planned work reaches) is named beside it.
    workedFromLowEndOfRange: deal.careful ? { low: deal.careful.low, insteadOf: deal.careful.middle, rangeHigh: deal.careful.high } : null,
    needsResaleValue: pending,
    price: deal.purchasePrice,
    resale: n(deal.arv),
    resaleBasis: deal.resaleBasis ?? null,
    fullyRenovatedValue: deal.fullyRenovated ?? null,
    renovationWithReserve: deal.rehabWithReserve,
    holding: deal.holdingCost,
    financing: deal.financingCost,
    buyingCosts: deal.closingBuy,
    sellingCosts: n(deal.closingSell),
    totalProjectCost: n(deal.totalCost),
    // A partner's share of what the costs leave: not a cost, and resale - totalProjectCost - partnerCut = profit.
    partnerCut: pending ? null : (deal.partnerCut ?? 0),
    profit: n(deal.profit),
    marginPct: !pending && deal.arv > 0 ? pct(deal.profit / deal.arv) : null,
    maximumOffer: n(deal.maxAllowableOffer),
    targetProfit: deal.targetProfit ?? null,
    downsideProfit: n(deal.worstCaseProfit),
    decidingFactor: deal.decidingFactor,
    withheld: (deal.withheld ?? []).map((r) => r.message),
    // A deal worked out from itemised numbers (My numbers, 2026-11-30): whose numbers they are ("mine", "typical" or
    // "deal", changed for this deal) and every line, unrounded. Both null for a deal worked out with the six rough numbers.
    numbers: moneyWhose(deal.terms),
    lines: deal.lines ?? null,
  };
}

/** The words the screen shows for each mark, so the file says what its numbers are. */
function marks(x: ExportInput): string[] {
  const out: string[] = [];
  if (x.demo) out.push(`DEMO: ${DEMO_WARNING[x.demoKind]}`);
  // On screen each such figure carries a small "est."; the file says what that means once (flags.untested says it to a program).
  if (x.untested) out.push(`EST. (real sold prices): ${UNTESTED_WARNING.analysis}`);
  if (x.own) {
    out.push(
      x.own.quick
        ? `YOUR OWN NUMBERS: ${NO_SALES_NOTE.quick}`
        : `NO SOLD PRICES: ${x.own.why ? `${x.own.why} ` : ""}RenoFlip estimated no resale value for this house and made none up. ${x.own.resale === null ? "No resale value has been entered, so the file holds no offer, profit or verdict." : "The resale value is the one the person entered; the offer and the profit are worked from it and nothing checks it."}`,
    );
  }
  const estimate = x.analysisEstimate || !!x.scenario?.advisor?.estimate;
  if (estimate && !x.untested) out.push("ESTIMATE: what a renovation level adds to the resale is worked out with placeholder rates for each part's share of the value, not measured from these sales.");
  if (estimate && x.untested) out.push("What a renovation level adds to the resale is worked out with placeholder rates for each part's share of the value, not measured from these sales.");
  // Where the costs come from: the price list the plan was priced from, or (a deal saved before the list) the old placeholder rates.
  if (x.plan || x.scenario?.advisor) out.push(costsNote(x.plan?.basis?.priceList));
  if (x.scenario?.advisor?.reviewOpen) out.push("Scope changed: review the resale. The renovation scope was changed and the resale the scenario is worked on has not been confirmed for it.");
  // What the lender's terms and the buying, holding and selling costs are: the person's own, or typical starting points.
  const shown = x.scenario?.shown ?? x.report.deal;
  if (shown.lines) {
    const who = moneyWhose(x.scenario ? x.scenario.inputs : x.report.deal.terms);
    const whose = who === "deal" ? "as changed for this deal" : who === "mine" ? "the person's own (My numbers)" : "typical starting points, not quotes or a fee schedule";
    const tax = shown.lines.sell.excise;
    const state = tax.code ? StateName(tax.code) : "";
    const taxWords = tax.washington
      ? " Washington's state excise tax is worked out from the sale price by the Department of Revenue's graduated table."
      : tax.kind === "table" && state
        ? ` ${state}'s tax on the sale is worked out by RenoFlip's table for the state (${tax.source}${tax.verified === "secondary" ? ", a secondary source: an estimate" : ""}); local taxes are not counted.`
        : tax.kind === "mine"
          ? " The tax on the sale is the person's own rate."
          : state
            ? ` RenoFlip has no table for ${state}'s tax on this sale: none is counted.`
            : "";
    out.push(`The lender's terms and the buying, holding and selling costs are ${whose}; each line is under "lines".${taxWords}`);
  }
  out.push("Every figure is before income tax. A GO is a modelled result on these inputs, not an appraisal, an inspection or a lender's approval.");
  return out;
}

/** The deal as a plain object, ready for JSON.stringify. */
export function buildDealExport(x: ExportInput) {
  // The words the screen shows: an old deal's no-price sentences as today's (the figures are the deal's own).
  const report = inTodaysWords(x.report);
  const s = x.scenario;
  const below = s ? (s.shown.costsBelowTypical ?? []) : (report.deal.costsBelowTypical ?? []);
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: x.exportedAt.toISOString(),
    deal: { title: x.title, listing: x.source },
    flags: {
      demo: x.demo,
      untested: x.untested,
      // No sold prices behind the result; the resale value is the person's own, or not entered yet.
      noSoldPrices: !!x.own,
      needsResaleValue: !!x.own && x.own.resale === null,
      analysisResaleIsEstimate: x.analysisEstimate,
      scenarioResaleIsEstimate: !!s?.advisor?.estimate,
      costsBelowTypical: below.map((l) => ({ line: l.label, cost: l.cost, typicalLow: l.low, typicalHigh: l.high, typed: l.typed, ...(l.count ? { yourCount: l.count.qty, estimatedCount: l.count.estimate, countUnit: l.count.unit } : {}) })),
    },
    marks: marks(x),
    // How solid the resale value is for this house: the level, the reason, the range (lib/engine/confidence.ts). Null
    // where there are no comparable sales (the person's own resale value).
    resaleConfidence: (() => {
      const said = confidenceSaid(report.arv);
      return said ? { level: said.level, reason: said.reason, rangeLow: said.range?.low ?? null, rangeHigh: said.range?.high ?? null, middle: said.range?.middle ?? null } : null;
    })(),
    analysis: dealPart(report.deal),
    scenario: s
      ? {
          inputs: s.inputs,
          numbers: {
            ...dealPart(s.shown),
            marginPct: pct(s.live.margin),
            returnOnCostPct: pct(s.live.roiOnCost),
            returnOnCashPct: pct(s.live.roiOnCash),
            cashNeeded: s.live.cashNeeded,
            oneMoreMonth: s.live.oneMoreMonth,
            downsideWithOneMoreMonth: s.live.downsideWithMonth,
          },
          renovation: s.advisor
            ? {
                approach: s.advisor.approach,
                crewDiscountPct: pct(s.advisor.crewPct),
                resale: s.advisor.resale,
                reviewOpen: s.advisor.reviewOpen,
                lines: s.advisor.lines.map((l) => ({ key: l.key, line: l.label, action: l.action, cost: l.used, typedByYou: l.edited !== null, typicalLow: l.costLow, typicalHigh: l.costHigh, ...(l.how ? { listPrice: l.listed, pricedAs: l.how, laborSharePct: pct(l.labor ?? null) } : {}) })),
                addedJobs: (s.advisor.addons ?? []).map((j) => ({ id: j.id, job: j.label, cost: j.used, listPrice: j.listed })),
                choices: s.advisor.choices,
              }
            : null,
        }
      : null,
    plan: x.plan
      ? x.plan.items.map((i) => ({ key: i.key, line: i.label, need: i.need, action: i.action, costLikely: i.costLikely, costLow: i.costLow, costHigh: i.costHigh, addsToResale: x.own ? null : i.valueAdded, reason: i.reason, ...(i.estimateNote && !x.own ? { roughEstimate: i.estimateNote } : {}), ...(i.how ? { pricedAs: i.how, priceIs: i.confidence } : {}) }))
      : null,
    // Which price list the plan's costs are from; null for a plan priced before the list.
    priceList: x.plan?.basis?.priceList
      ? {
          region: x.plan.basis.priceList.region,
          updated: x.plan.basis.priceList.updatedAt,
          version: x.plan.basis.priceList.version,
          houseInRegion: x.plan.basis.priceList.inRegion,
          // Priced for the house's area, outside Seattle–Tacoma (2026-12-01): the list's prices times the area's factor against Seattle's.
          ...(x.plan.basis.priceList.area ? { pricedFor: x.plan.basis.priceList.area.name, areaMultiplier: x.plan.basis.priceList.area.multiplier, areaSource: x.plan.basis.priceList.area.source } : {}),
        }
      : null,
    rooms: x.assessment ? x.assessment.rooms.map((r) => ({ room: r.label, kind: areaKind(r.room, r.label), condition: r.condition, finish: r.finishLevel, needsWork: r.issues, keep: r.keep })) : null,
    soldHomes: report.arv.comps.map((c) => ({
      address: x.demo ? null : (c.sale.address ?? null),
      saleDate: c.sale.saleDate,
      price: c.sale.price,
      adjustedPrice: c.adjustedPrice,
      distanceMiles: c.distanceMiles,
      monthsAgo: c.monthsAgo,
      weight: c.weight,
      condition: c.sale.condition,
      sqft: c.sale.sqft,
    })),
    // The AI pictures exist with the deal in RenoFlip; the file names them, without their image data.
    aiPictures: (x.pictures ?? []).map((pic) => ({
      room: pic.room,
      kind: pic.mode === "stage" ? "AI concept · virtually staged" : "AI concept",
      shows: pic.work,
      made: pic.madeAt,
    })),
    aiPicturesNote: (x.pictures ?? []).length ? "AI concepts of a possible look, drawn from photos of the rooms (the listing's or the person's own): not the house's condition, hidden problems or its value. Say a staged picture is virtually staged wherever it is used, as many listing rules require. The pictures themselves stay in RenoFlip." : null,
  };
}

export type DealExport = ReturnType<typeof buildDealExport>;

/** A file name from the deal's title and the day on the area's clock: "renoflip-4821-orchard-loop-rd-2026-11-28.json". */
export function exportFileName(title: string, at: Date): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: AREA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `renoflip-${slug || "deal"}-${day}.json`;
}
