/**
 * Deal Studio's export (2026-11-28): one deal as a JSON file the person downloads — the analysis' numbers, the
 * person's scenario and its numbers when they changed anything, the renovation plan line by line, the sold homes the
 * value rests on, and every honesty mark the screen shows (DEMO, UNTESTED, ESTIMATE, costs below the typical range).
 *
 * What it never holds: photos (the person's own or the listing's), the account, or anything the screen does not
 * show. The numbers are the screen's own: the scenario's come from the same liveNumbers() the Studio draws with.
 *
 * Pure: built in the browser from what the result already holds; nothing is sent anywhere.
 */
import type { Report } from "@/lib/engine/types";
import { inTodaysWords } from "@/lib/engine/deal";
import { moneyWhose, type StudioInputs, type LiveNumbers } from "@/lib/engine/studio";
import type { ApproachId, CostEdit, CostLine, ResaleBasis, ScopeMap } from "@/lib/engine/advisor";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { RenovationPlan } from "@/lib/engine/renovation";
import { DEMO_WARNING, UNTESTED_WARNING } from "@/lib/data/demo";
import { AREA_TIME_ZONE } from "@/lib/area";

export const EXPORT_FORMAT = "renoflip-deal";
export const EXPORT_VERSION = 1;

/** The scenario part, as the Studio holds it. */
export interface ExportScenario {
  inputs: StudioInputs;
  live: LiveNumbers;
  /** The scenario's deal as the screen shows it (studio.shown.deal): the live numbers with the gate applied (never GO
   *  on real sold prices) and the scope's notes (costs below the typical range). */
  shown: Report["deal"];
  advisor: null | {
    approach: ApproachId | null;
    choices: ScopeMap;
    crewPct: number;
    costs: CostEdit[];
    resale: { basis: ResaleBasis; value: number };
    lines: CostLine[];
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
}

const pct = (n: number | null) => (n === null ? null : Math.round(n * 10000) / 100);

function dealPart(deal: Report["deal"]) {
  return {
    verdict: deal.verdict,
    price: deal.purchasePrice,
    resale: deal.arv,
    resaleBasis: deal.resaleBasis ?? null,
    fullyRenovatedValue: deal.fullyRenovated ?? null,
    renovationWithReserve: deal.rehabWithReserve,
    holding: deal.holdingCost,
    financing: deal.financingCost,
    buyingCosts: deal.closingBuy,
    sellingCosts: deal.closingSell,
    totalProjectCost: deal.totalCost,
    // A partner's share of what the costs leave: not a cost, and resale - totalProjectCost - partnerCut = profit.
    partnerCut: deal.partnerCut ?? 0,
    profit: deal.profit,
    marginPct: deal.arv > 0 ? pct(deal.profit / deal.arv) : null,
    maximumOffer: deal.maxAllowableOffer,
    targetProfit: deal.targetProfit ?? null,
    downsideProfit: deal.worstCaseProfit,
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
  if (x.untested) out.push(`UNTESTED: ${UNTESTED_WARNING.analysis}`);
  const estimate = x.analysisEstimate || !!x.scenario?.advisor?.estimate;
  if (estimate) out.push("ESTIMATE: what a renovation level adds to the resale is worked out with placeholder rates for each part's share of the value, not measured from these sales.");
  if (x.plan || x.scenario?.advisor) out.push("Costs are placeholder contractor rates for the Seattle area, not quotes for this house.");
  if (x.scenario?.advisor?.reviewOpen) out.push("Scope changed: review the resale. The renovation scope was changed and the resale the scenario is worked on has not been confirmed for it.");
  // What the lender's terms and the buying, holding and selling costs are: the person's own, or typical starting points.
  const shown = x.scenario?.shown ?? x.report.deal;
  if (shown.lines) {
    const who = moneyWhose(x.scenario ? x.scenario.inputs : x.report.deal.terms);
    const whose = who === "deal" ? "as changed for this deal" : who === "mine" ? "the person's own (My numbers)" : "typical starting points, not quotes or a fee schedule";
    out.push(`The lender's terms and the buying, holding and selling costs are ${whose}; each line is under "lines".${shown.lines.sell.excise.washington ? " Washington's state excise tax is worked out from the sale price by the Department of Revenue's graduated table." : ""}`);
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
      analysisResaleIsEstimate: x.analysisEstimate,
      scenarioResaleIsEstimate: !!s?.advisor?.estimate,
      costsBelowTypical: below.map((l) => ({ line: l.label, cost: l.cost, typicalLow: l.low, typicalHigh: l.high, typed: l.typed })),
    },
    marks: marks(x),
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
                lines: s.advisor.lines.map((l) => ({ key: l.key, line: l.label, action: l.action, cost: l.used, typedByYou: l.edited !== null, typicalLow: l.costLow, typicalHigh: l.costHigh })),
                choices: s.advisor.choices,
              }
            : null,
        }
      : null,
    plan: x.plan
      ? x.plan.items.map((i) => ({ key: i.key, line: i.label, need: i.need, action: i.action, costLikely: i.costLikely, costLow: i.costLow, costHigh: i.costHigh, addsToResale: i.valueAdded, reason: i.reason }))
      : null,
    rooms: x.assessment ? x.assessment.rooms.map((r) => ({ room: r.label, kind: r.room, condition: r.condition, finish: r.finishLevel, needsWork: r.issues, keep: r.keep })) : null,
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
