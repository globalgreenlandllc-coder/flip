"use client";

import type { ZipSignals } from "@/lib/data/zip-stats";
import { areaWords, listDay, pricesWords } from "@/lib/pricing/words";
import { REPAIR_RECIPES } from "@/lib/engine/prices";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Report } from "@/lib/engine/types";
import type { RenovationPlan } from "@/lib/engine/renovation";
import type { PhotoAssessment } from "@/lib/vision/schema";
import type { ListingInfo } from "@/lib/listing/fetch-listing";
import type { DataSource } from "@/lib/data/house-data";
import type { SubjectSources } from "@/lib/listing/subject";
import { VerdictPill } from "@/components/ui/verdict";
import { DemoBanner, DemoTag, EstMark, NoSalesNote } from "@/components/ui/demo";
import { Icon } from "@/components/ui/icon";
import { StandingChip, TONE, lossText } from "@/components/ui/tone";
import { dealStanding, priceWords, toneOf, wholeOffer } from "@/lib/engine/deal-line";
import { inTodaysWords } from "@/lib/engine/deal";
import { CompsTable, DealTable, Narrative, RiskFlags, Sensitivity, SourceBlock, SubjectLine, ValueStats, money } from "./report-view";
import { PlanView } from "./plan-view";
import { belowTypicalWords, resaleIsEstimate, resaleWords } from "./resale";
import { AssessmentView, ListingCard } from "./assessment-view";
import { OlderCopyNote } from "./older-copy";
import { OfferLab, SaveScenarioButton, TimelineCard, useStudio, type Studio } from "./studio";
import { DealLine, forTargetWords, type LineJump } from "./deal-line";
import { NeighborhoodCard } from "./neighborhood";
import { lineView, type LineViewKey } from "@/lib/engine/line-views";
import { CompsSummary, OwnResaleCard, SectionBar, type SectionKey } from "./comps-summary";
import { needsResale } from "@/lib/engine/own-resale";
import { AdvisorPanel, CompsForPlan } from "./advisor";
import { RoomViews } from "./room-views";
import type { PictureKit } from "./room-pictures";
import type { PictureRef } from "@/lib/api/pictures";
import type { PictureAllowance } from "@/lib/usage/pictures";
import type { PhotoSource } from "@/lib/pictures/listing-photo";
import { ExportControls } from "./export-controls";
import { buildDealExport, exportFileName } from "@/lib/api/deal-export";
import { resaleIsEstimate as scopeResaleIsEstimate } from "@/lib/engine/advisor";
import type { OpenScenario } from "@/lib/api/scenario";
import { dealTitle, type DealPayload } from "@/lib/deals";
import { SaveDealButton } from "@/components/app/save-deal-button";
import type { FinderRepair } from "@/lib/engine/types";
import { REPAIR_NAME, noPhotosNote, repairWords } from "@/lib/finder/no-photos";
import { keptNoPhotos } from "@/lib/engine/no-photos-mark";
import { analyzeHref } from "@/components/finder/shared";
import { verdictShort } from "@/lib/engine/verdict-words";

/**
 * A new analysis of the same home, the form filled and waiting (no note of a click: nothing starts by itself), for a
 * saved deal no photos were read for. Null without the home's address.
 */
function againHref(listing: ListingInfo | null | undefined, report: Report, repair: FinderRepair): string | null {
  const address = listing?.address;
  if (!address) return null;
  const s = report.subject;
  // The profit this deal was held to (its search's, since the audit of 2026-12-02: RF-01) goes with it, so the same home
  // analysed again with its photos is not held to another figure.
  const target = report.deal.terms?.targetProfit ?? report.deal.targetProfit;
  return analyzeHref({ address, price: listing?.price ?? report.deal.purchasePrice, beds: s.beds, baths: s.baths, sqft: s.sqft > 0 ? s.sqft : null }, repair, undefined, typeof target === "number" ? target : undefined);
}

export interface PhotosUsed {
  uploaded: number;
  fromListing: number;
  failed: number;
  leftOut?: number;
}

export interface ResultViewProps {
  report: Report;
  plan?: RenovationPlan | null;
  assessment?: PhotoAssessment | null;
  listing?: ListingInfo | null;
  /** The zip code's market statistics, for where to open (lib/data/zip-stats.ts). */
  zipMarket?: ZipSignals | null;
  demo: boolean;
  untested: boolean;
  /** Why a demo stands where real sold prices were connected (lib/data/house-data.ts Fallback). */
  fallbackWhy?: string;
  sources?: SubjectSources;
  data?: DataSource;
  conditionFrom: "photos" | "record";
  photosUsed?: PhotosUsed | null;
  /** The person's own photos, as this browser holds them (blob: links), shown in the panel at the top. */
  previews?: string[];
  /**
   * Where each photo the reading was sent came from, in its numbering (lib/pictures/listing-photo.ts): the room views
   * show a room's photo, the person's own or the listing's, and picture it from that. Absent: a result from before it.
   */
  photoSources?: PhotoSource[];
  title: string;
  /** "h1" where the title is the page's own heading (a saved deal); "h2" under a page that has its own (Check a house). */
  titleAs?: "h1" | "h2";
  /** The line under the title. Without one it is said from the house: its area, rooms and size — in a demo only what
   *  the listing (or the caller) gave, never the made-up record's. */
  subtitle?: string;
  /** Quick numbers: the renovation figure the person typed, when they typed one; the deal used it instead of the
   *  condition's estimate. */
  rehabTyped?: number | null;
  /** Quick numbers: the person typed the profit target, so it is called theirs. A full analysis uses the default. */
  targetSet?: boolean;
  /** What the price beside "most you could offer" is: the listing's asking price, or the price typed in Quick numbers. */
  priceWhat?: string;
  /** Delete and the like: whatever else the page offers, top right. */
  actions?: React.ReactNode;
  /** A saved deal's own notes, right under its title (the deal's stage and what was noted at it: components/deals/stage-note.tsx). */
  beneath?: React.ReactNode;
  /**
   * How the result is saved (Deal Studio, 2026-11-28): a new result is saved as a deal, with the person's scenario when
   * they changed anything; a saved deal saves its scenario.
   */
  /** `kept`: the deal the analysis saved this new result as by itself (a run on the free analysis): the page goes on with it. */
  save?: { kind: "new"; payload: DealPayload; kept?: string } | { kind: "saved"; dealId: string };
  /** A saved deal's scenario to open on (lib/api/scenario.ts readScenario). */
  scenario?: OpenScenario | null;
  /**
   * AI before/after pictures of the rooms (2026-11-28): whether they are set up on this site, the ones a saved deal
   * keeps, and where the person's month stands. Absent: no pictures (Quick numbers has no photos).
   */
  pictures?: {
    enabled: boolean;
    list: PictureRef[];
    allowance: PictureAllowance | null;
    /** Told each time the month's count moves here, so the page's next result opens on the count as it stands (not as it stood when the page loaded). */
    onAllowance?: (a: PictureAllowance) => void;
    /** The analysis result these pictures are of (lib/pictures/result-id.ts); null on a deal saved before results had one. */
    resultId?: string | null;
  };
  back?: { href: string; label: string };
  /**
   * No sold prices are behind this result (2026-11-30, lib/engine/own-resale.ts): the report is worked on the resale
   * value the person entered, or (`resale` null) holds no value yet. `why`: the provider's reason, when a house was
   * looked up. `quick`: Quick numbers on the person's own figures. `set`: a new value was entered; `dealId` is the deal
   * this result was saved as on this screen, when it was.
   */
  own?: { resale: number | null; why?: string; quick?: boolean; set: (value: number, dealId: string | null) => void; saving?: { status: "idle" | "saving" | "saved" | "error"; message?: string } };
  /**
   * No photos were read (Report.noPhotos: a deal finder home whose photos could not be had): why, as the analysis found
   * it, on a new result; and what "Add photos" does there (the form above takes them). A saved deal links to a new
   * analysis of the same home instead.
   */
  noPhotos?: { why?: string | null; onAddPhotos?: () => void };
}

/** Where the condition, and so the work, came from: the photos, the property record (Quick numbers), or the repair chosen in the deal finder. */
export type ConditionFrom = "photos" | "record" | "choice";

type TabKey = "overview" | "plan" | "comps" | "risk";

/** The address of each step and part of a result (2026-12-01): a plain `#name`, so a reload or a link opens on it. */
const STEP_HASH: Record<1 | 2 | 3, string> = { 1: "check-the-deal", 2: "plan-the-renovation", 3: "review-and-save" };
const TAB_HASH: Record<TabKey, string> = { plan: "renovation-budget", comps: "resale-and-comps", overview: "deal-math", risk: "property-checks" };
/** The rooms ("See the renovation", above the tabs) and the stress test under Deal math. */
const ROOMS_HASH = "see-the-renovation";
const DOWNSIDE_HASH = "test-the-downside";
const ourHash = (name: string) => Object.values(STEP_HASH).includes(name) || Object.values(TAB_HASH).includes(name) || name === ROOMS_HASH || name === DOWNSIDE_HASH;

/**
 * The names this page has written into the address or already followed ("path#name"), for as long as it is loaded: a
 * result opened later on the same page (a second analysis, a new Quick numbers run) is never sent to the step the last
 * one was left on. A reload starts afresh, and so follows the address it opens on.
 */
const usedHashes = new Set<string>();

/**
 * Puts `#name` in the address, or takes it out (null), without a jump or a new history entry (the page scrolls itself).
 * The history state is left to Next (null): it then takes the address as its own, so a router.refresh() (the stage
 * control) keeps it, instead of putting back the address the page was opened on.
 */
function keepHash(name: string | null) {
  try {
    const url = new URL(window.location.href);
    url.hash = name ?? "";
    if (name) usedHashes.add(`${url.pathname}#${name}`);
    if (url.href === window.location.href) return;
    window.history.replaceState(null, "", url);
  } catch {
    /* an address that cannot be rewritten: the page works the same without it */
  }
}

const area = (submarket: string) => (/^\d{5}$/.test(submarket) ? `zip code ${submarket}` : submarket);

/**
 * The line under the address, from the house. Real numbers: the area, rooms and size as read. A demo: only what the
 * listing (or the caller) gave — the made-up record's zip code, rooms and size are not this house's and are never put
 * under its address (the review of 2026-11-27: "zip code 98103 · 3 beds" under a Tacoma address). Null: nothing to say.
 */
function houseLine(subject: Report["subject"], sources: SubjectSources | undefined, demo: boolean): string | null {
  const words: Record<"sqft" | "beds" | "baths", string | null> = {
    beds: subject.beds !== null ? `${subject.beds} beds` : null,
    baths: subject.baths !== null ? `${subject.baths} baths` : null,
    sqft: `${subject.sqft.toLocaleString("en-US")} sqft`,
  };
  if (!demo) return [area(subject.submarket), words.beds, words.baths, words.sqft].filter(Boolean).join(" · ");
  if (!sources) return null;
  const given = (["beds", "baths", "sqft"] as const).filter((k) => sources[k] === "listing" || sources[k] === "caller").map((k) => words[k]);
  return given.length ? given.filter(Boolean).join(" · ") : null;
}

/** The person's own photos, or a quiet panel saying what was read. A listing's photos are shown room by room, in the room views. */
function PhotoPanel({ previews, photosUsed, assessment, conditionFrom }: { previews?: string[]; photosUsed?: PhotosUsed | null; assessment?: PhotoAssessment | null; conditionFrom: ConditionFrom }) {
  const [shown, setShown] = useState(0);
  const read = photosUsed ? photosUsed.uploaded + photosUsed.fromListing : 0;
  if (previews && previews.length > 0) {
    const current = previews[Math.min(shown, previews.length - 1)];
    return (
      <div className="relative min-h-[300px] overflow-hidden rounded-[15px] bg-ink-100" data-photo-panel="photos">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current} alt="One of your photos of this house" className="absolute inset-0 h-full w-full object-cover" />
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md bg-white/95 px-2.5 py-1.5 text-xs font-bold text-ink-900">
          <Icon name="camera" className="h-4 w-4" />
          Your photos
        </span>
        {previews.length > 1 && (
          <div className="absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] gap-2 overflow-x-auto">
            {previews.slice(0, 8).map((url, i) => (
              <button
                key={url}
                type="button"
                onClick={() => setShown(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-pressed={i === shown}
                className={`h-11 w-14 shrink-0 overflow-hidden rounded-md border-2 ${i === shown ? "border-white" : "border-transparent opacity-80"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="relative flex min-h-[300px] flex-col justify-end overflow-hidden rounded-[15px] bg-gradient-to-br from-[#f3f1ec] via-[#e6e3dc] to-[#d7d3ca] p-6" data-photo-panel="none">
      <Icon name="home" className="absolute -right-6 -top-4 h-56 w-56 text-white/55" strokeWidth={1} />
      <div className="relative">
        <p className="eyebrow text-[#b9411d]">{conditionFrom === "photos" ? "Read from the photos" : "No photos read"}</p>
        <p className="mt-2 max-w-sm text-lg font-bold leading-snug tracking-tight text-ink-900">
          {conditionFrom === "photos" && assessment
            ? `${assessment.overallCondition[0].toUpperCase()}${assessment.overallCondition.slice(1)} condition${read ? `, from ${read} photo${read === 1 ? "" : "s"}` : ""}.`
            : "The condition comes from the property record."}
        </p>
        <p className="mt-1.5 max-w-sm text-sm text-ink-700">Room by room, and what to fix, under Renovation budget.</p>
      </div>
    </div>
  );
}

/**
 * No photos were read for this home (2026-11-30, "Full analysis never stops"): what the work is instead, one short note,
 * and the way to add the photos. The note is the only place it is said besides the verdict's own reason.
 */
function NoPhotosPanel({ repair, why, onAddPhotos, again }: { repair: FinderRepair; why?: string | null; onAddPhotos?: () => void; again: string | null }) {
  return (
    <div className="relative flex min-h-[220px] flex-col justify-end overflow-hidden rounded-[15px] bg-gradient-to-br from-[#f3f1ec] via-[#e6e3dc] to-[#d7d3ca] p-6" data-photo-panel="choice" data-no-photos={repair}>
      <Icon name="home" className="absolute -right-6 -top-4 h-56 w-56 text-white/55" strokeWidth={1} />
      <div className="relative">
        <p className="eyebrow text-[#b9411d]">No photos read</p>
        <p className="mt-2 max-w-md text-lg font-bold leading-snug tracking-tight text-ink-900">{REPAIR_NAME[repair]} repair: your choice in the deal finder.</p>
        <p className="mt-1.5 max-w-xl text-sm text-ink-700" data-no-photos-note>
          {noPhotosNote(repair)} It is {repairWords(repair)}.{why ? ` ${why}` : ""}
        </p>
        {(onAddPhotos || again) && (
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {onAddPhotos ? (
              <button type="button" onClick={onAddPhotos} className="btn-secondary px-3 py-1.5 text-sm" data-add-photos>
                Add photos
              </button>
            ) : (
              <Link href={again!} className="btn-secondary px-3 py-1.5 text-sm" data-add-photos>
                Add photos
              </Link>
            )}
            <span className="text-xs text-ink-500">Running it again with the photos uses one analysis.</span>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The target the most-to-offer was solved for, in words: the amount the deal used (a full analysis always uses the
 * default; Quick numbers the one typed, which is the person's). A deal saved before the target was kept says only
 * "the profit target".
 */
function targetWords(deal: Report["deal"], targetSet: boolean): { the: string; offerFor: string } {
  const t = deal.targetProfit;
  if (typeof t !== "number") return { the: "the profit target", offerFor: "for the profit target" };
  return targetSet ? { the: `your ${money(t)} target`, offerFor: `for your ${money(t)} profit target` } : { the: `the ${money(t)} target`, offerFor: `for a ${money(t)} profit` };
}

/**
 * The heading of the decision, in plain words, from the verdict and the numbers behind it. TIGHT has two meanings
 * (lib/engine/deal.ts): the target is met but the downside is not, or there is profit short of the target. On demo
 * numbers the heading says so.
 */
function decisionHeading(deal: Report["deal"], demo: boolean, targetSet: boolean): string {
  const { the } = targetWords(deal, targetSet);
  const t = deal.targetProfit;
  let text: string;
  if (deal.verdict === "GO") text = `The deal meets ${the} and holds on the downside.`;
  // The numbers work by the person's own resale value (no sold prices): said as theirs, never as a bare GO.
  else if (deal.verdict === "WORKS") text = `By your resale value, the deal meets ${the} and holds on the downside.`;
  // The numbers work, on weak comparable sales (at the low end of the range, where the deal is worked from it): the
  // comps are what to check.
  else if (deal.verdict === "CHECK THE COMPS") text = deal.careful ? `The deal meets ${the} at the low end of the resale range. Check the comps.` : `The deal meets ${the}, but the comparable sales are weak. Check the comps.`;
  else if (deal.verdict === "PASS") text = "Not at this price: it loses money.";
  // No photos read: the numbers work on the repair the person chose, not on what the house was seen to need.
  else if (deal.verdict === "CHECK FIRST" && (deal.withheld ?? []).some((r) => r?.code === "NO_PHOTOS")) text = `The deal meets ${the} on your repair choice. No photos were read: check the house.`;
  else if (deal.verdict === "TIGHT") {
    const metTarget = typeof t === "number" ? deal.profit >= t : deal.worstCaseProfit > 0 ? false : null;
    text = metTarget === true ? `It meets ${the}, but not on the downside.` : metTarget === false ? `Profitable, but short of ${the}.` : "A thin deal at this price.";
  } else text = "The numbers work. Something is still open.";
  return demo ? `On demo numbers: ${text[0].toLowerCase()}${text.slice(1)}` : text;
}

/**
 * The design's four tiles (2026-12-01, Deal Studio part 2): the most to offer on a dark tile, the profit, the margin and
 * the renovation with its reserve. Every figure is the deal's own (the one on the screen), with the marks the deal line
 * gives the same figure: DEMO on demo numbers, est. where it rests on the resale estimate. They follow the line's view
 * (Base / Downside / +1 month): the profit, the margin and the work are the view's; the offer is always the plan's,
 * and says so while another view is shown.
 */
function GlanceTiles({ deal, studio, demo, untested, targetSet, viewKey, priceCalled }: { deal: Report["deal"]; studio: Studio; demo: boolean; untested: boolean; targetSet: boolean; viewKey: LineViewKey; /** "the asking price" or "your price" (lib/engine/deal-line.ts priceWords). */ priceCalled: string }) {
  const est = !demo && untested && deal.resaleChoice !== "mine";
  const mark = (onDark = false) => (demo ? <DemoTag className="ml-1.5" /> : est ? <EstMark className="ml-1.5" onDark={onDark} /> : null);
  const months = studio.inputs?.months ?? deal.terms?.holdingMonths;
  const base = lineView("base", deal, months, studio.live);
  const view = (viewKey !== "base" ? lineView(viewKey, deal, months, studio.live) : null) ?? base;
  const viewed = !!view && view.key !== "base";
  const tag = viewed ? (
    <span className="ml-1.5 rounded bg-ink-950 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white" data-glance-view>
      {view!.key === "downside" ? "Downside" : "+1 month"}
    </span>
  ) : null;
  const offer = deal.maxAllowableOffer;
  const profit = view ? view.profit : deal.profit;
  const putIn = view ? view.putIn : deal.rehabWithReserve;
  const resale = view ? view.resale : deal.arv;
  const margin = resale > 0 && Number.isFinite(profit) ? profit / resale : null;
  // The work and its reserve as the renovation budget adds them up (its "Renovation" and "Reserve" rows), where the
  // result has one; otherwise the total only. In the downside the work is the plan's, made higher.
  const work = studio.live && studio.advisor ? studio.advisor.now.cost.rehab : null;
  const reserve = work !== null ? deal.rehabWithReserve - work : null;
  const toneKey = toneOf(view ? view.standing : dealStanding(deal));
  const tone = TONE[toneKey];
  // A solid colour on real figures; a demo's is soft and hatched.
  const solid = !demo;
  // The target in the line's own words: the person's where they typed or changed it.
  const targetChanged = !!(studio.analysed && studio.inputs && Math.abs(studio.inputs.targetProfit - studio.analysed.targetProfit) > 0.005);
  const value = "tabular mt-2 text-[clamp(18px,5.4vw,24px)] font-bold leading-none tracking-[-0.04em] sm:text-[30px]";
  return (
    <dl className="mt-5 grid grid-cols-2 overflow-hidden rounded-[12px] border border-ink-200 lg:grid-cols-4" data-glance-tiles data-glance-view-key={view?.key ?? "base"}>
      {/* Neutral dark, never green (2026-12-01, the owner: "in profit, green; in negative, red"): green is the profit's
          alone, so a green tile beside a loss never says the house is worth it. */}
      <div className="min-w-0 bg-ink-950 p-4 text-white sm:p-5" data-glance="offer">
        <dt className="flex flex-wrap items-center text-xs font-semibold text-white/80">
          Maximum offer{mark(true)}
          {viewed && <span className="ml-1.5 rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white" data-glance-base>Base</span>}
        </dt>
        <dd className={value} data-glance-value>
          {!(offer >= 0) ? "None" : money(wholeOffer(offer))}
        </dd>
        <dd className="mt-2 text-[11px] leading-snug text-white/75">{!(offer >= 0) ? "No price reaches the target" : forTargetWords(deal, targetSet || targetChanged, est)}</dd>
      </div>
      {/* The profit in the deal's colour, whole tile: green where it makes the target and holds, amber where it is
          thin, red for none or a loss (lib/engine/deal-line.ts dealStanding). On made-up demo sales a soft, hatched
          ground, never a plain colour. Which price it is at is said too (2026-12-01): beside the most to offer,
          "Potential net profit" read as the offer's. */}
      <div className={`min-w-0 border-l border-ink-200 p-4 sm:p-5 ${solid ? `${tone.bar} text-white` : `${tone.soft} demo-hatch`}`} data-glance="profit" data-glance-tone={toneKey}>
        <dt className={`flex flex-wrap items-center text-xs font-semibold ${solid ? "text-white/85" : "text-ink-700"}`}>Profit at {priceCalled}{mark(solid)}{tag}</dt>
        <dd className={`${value} ${solid ? "text-white" : tone.text}`} data-glance-value>
          {money(profit)}
        </dd>
        <dd className={`mt-2 text-[11px] leading-snug ${solid ? "text-white/80" : "text-ink-700"}`}>{view?.key === "downside" && view.shock ? `Resale ${Math.round(view.shock.resale * 100)}% lower, the work ${Math.round(view.shock.work * 100)}% higher` : view?.key === "month" ? "With one more month of holding and interest" : `If you pay ${money(deal.purchasePrice)} · before tax`}</dd>
      </div>
      <div className="min-w-0 border-t border-ink-200 bg-[#fbfcfa] p-4 sm:p-5 lg:border-l lg:border-t-0" data-glance="margin">
        <dt className="flex flex-wrap items-center text-xs font-semibold text-ink-500">Profit margin{mark()}{tag}</dt>
        <dd className={`${value} ${tone.text}`} data-glance-value>
          {margin === null ? "—" : `${(margin * 100).toFixed(1)}%`}
        </dd>
        <dd className="mt-2 text-[11px] leading-snug text-ink-500">Net profit ÷ projected resale</dd>
      </div>
      <div className="min-w-0 border-l border-t border-ink-200 bg-[#fbfcfa] p-4 sm:p-5 lg:border-t-0" data-glance="renovation">
        <dt className="flex flex-wrap items-center text-xs font-semibold text-ink-500">
          Renovation + reserve
          {demo ? <DemoTag className="ml-1.5" /> : null}
          {tag}
        </dt>
        <dd className={`${value} text-ink-950`} data-glance-value>
          {money(putIn)}
        </dd>
        <dd className="mt-2 text-[11px] leading-snug text-ink-500">{viewed && Math.abs(putIn - deal.rehabWithReserve) >= 0.5 ? `The plan's ${money(deal.rehabWithReserve)}, made higher` : work !== null && reserve !== null && reserve >= 0 ? `${money(work)} work + ${money(reserve)} reserve` : "With a reserve for what photos cannot show"}</dd>
      </div>
    </dl>
  );
}

/**
 * The purchase decision: the verdict, then the deal in one line (components/report/deal-line.tsx: for sale at → put in
 * → sells for about → you make about, and the most to offer in its own box under it) and the same thing as a sentence; under it the downside and what
 * the resale rests on. Every figure is the report's own; in a demo each one carries DEMO. (Until 2026-11-29 the card
 * held four tiles: the most to offer, the profit, the margin and the renovation. The line says all four, in order.)
 */
function VerdictCard({ report, analysed, studio, onReset, demo, untested, targetSet, priceKind, go, onTimeline }: { report: Report; analysed: Report["deal"]; studio: Studio; onReset: () => void; demo: boolean; untested: boolean; targetSet: boolean; priceKind: "asking" | "entered"; go: (to: LineJump) => void; /** "Test timeline and costs": the timeline card. */ onTimeline: () => void }) {
  const { deal, arv } = report;
  const { changed, editable } = studio;
  const own = deal.resaleBasis === "own";
  // The view the line shows (Base / Downside / +1 month), held here so the tiles above it follow it.
  const [viewKey, setViewKey] = useState<LineViewKey>("base");
  const label = demo ? "Demo numbers" : untested ? "An estimate from real sold prices" : own ? "Worked on your resale value" : "Estimate";
  const resale = resaleWords(deal);
  // No sold prices, and no resale value entered yet: the price and the work, and no decision (there is none to make).
  if (needsResale(deal)) {
    return (
      <div className="scroll-mt-36 rounded-[14px] border border-ink-200 bg-white p-5 outline-none sm:p-7" data-verdict-card data-verdict-pending tabIndex={-1}>
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-500" data-card-eyebrow>The deal so far</p>
        <p className="mt-2 text-[22px] font-bold leading-snug tracking-[-0.035em] text-ink-950 sm:text-[26px]" data-decision-heading>
          What to offer needs your resale value.
        </p>
        <DealLine deal={deal} arv={arv} analysed={analysed} studio={studio} demo={demo} untested={untested} targetSet={targetSet} priceKind={priceKind} go={go} />
      </div>
    );
  }
  // The deal's colour, first thing on the card (2026-12-01, the owner: "if this house is in profit, show green; if
  // it's negative, not worth it, show it in red"): a bar across its top and its heading. The one rule every money
  // colour follows (lib/engine/deal-line.ts dealStanding), so it moves with the price as the line does.
  const cardTone = toneOf(dealStanding(deal));
  const ct = TONE[cardTone];
  return (
    <div className={`scroll-mt-36 rounded-[14px] border bg-white p-5 outline-none sm:p-7 ${ct.line}`} data-verdict-card data-card-tone={cardTone} tabIndex={-1}>
      <div aria-hidden className={`-mx-5 -mt-5 mb-5 h-2 rounded-t-[13px] sm:-mx-7 sm:-mt-7 sm:mb-6 ${ct.bar} ${demo ? "demo-hatch" : ""}`} data-card-tone-bar />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-500" data-card-eyebrow>{changed ? "Your scenario at a glance" : "Your deal at a glance"}</p>
          <p className={`mt-2 text-[22px] font-bold leading-snug tracking-[-0.035em] sm:text-[26px] ${ct.text}`} data-decision-heading>
            {decisionHeading(deal, demo, targetSet)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The design's "Financial target met" (2026-12-01): only on a GO, which the gates give on solid comparable
              sales and photos read (CHECK THE COMPS and CHECK FIRST never carry it), and never on demo numbers. */}
          {deal.verdict === "GO" && !demo && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e5efe0] px-3 py-1.5 text-xs font-semibold text-[#24502f]" data-target-met>
              <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.5} />
              Financial target met
            </span>
          )}
          <VerdictPill verdict={deal.verdict} demo={demo} untested={untested} />
        </div>
      </div>
      <GlanceTiles deal={deal} studio={studio} demo={demo} untested={untested} targetSet={targetSet} viewKey={viewKey} priceCalled={priceWords({ price: deal.purchasePrice, analysedPrice: analysed.purchasePrice, priceKind })} />
      <DealLine deal={deal} arv={arv} analysed={analysed} studio={studio} demo={demo} untested={untested} targetSet={targetSet} priceKind={priceKind} go={go} viewKey={viewKey} onViewKey={setViewKey} />
      {/* Under the line: the downside, the return on cash where there is no lab to show it, what the resale rests on,
          and what the profit is after. */}
      <dl className="mt-5 grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
        <div className="flex flex-wrap items-baseline gap-x-2" data-card-row="Downside profit">
          <dt className="flex items-center gap-1.5 text-ink-700">
            <Icon name="info" className="h-4 w-4 text-ink-500" />
            Downside profit (resale 10% lower, the work 20% higher)
            {/* It rests on the same resale as the offer and the profit: it carries their marks. */}
            {demo ? <DemoTag /> : untested && deal.resaleChoice !== "mine" ? <EstMark /> : null}
          </dt>
          <dd className={`tabular font-bold ${lossText(deal.worstCaseProfit)}`}>{money(deal.worstCaseProfit)}</dd>
        </div>
        {/* The design's line under the deal (2026-12-01): what one more month does to that cushion, with the way to test
            it. The month's cost is the engine's own (lib/engine/studio.ts liveNumbers: oneMoreMonth.cost). */}
        {studio.live && studio.live.oneMoreMonth.cost > 0 && (
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-ink-700 sm:col-span-2" data-card-row="One more month">
            <span data-card-month-line>
              {deal.worstCaseProfit > 0 && studio.live.downsideWithMonth < 0
                ? `One extra month could erase the downside cushion: it costs about ${money(studio.live.oneMoreMonth.cost)}.`
                : `One extra month costs about ${money(studio.live.oneMoreMonth.cost)} in holding costs and interest.`}
              {demo ? <DemoTag className="ml-1.5 align-middle" /> : null}
            </span>
            <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-950 underline decoration-ink-300 underline-offset-2 hover:decoration-ink-950" onClick={onTimeline} data-card-test-timeline>
              Test timeline and costs
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
            </button>
            <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-950 underline decoration-ink-300 underline-offset-2 hover:decoration-ink-950" onClick={() => go("risk")} data-card-see-checks>
              See the property checks
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
            </button>
          </p>
        )}
        {/* Deal Studio's lab, right under the card, shows the returns; a deal that cannot be worked again has no lab. */}
        {!studio.live && !Number.isNaN(deal.roi) && (
          <div className="flex flex-wrap items-baseline gap-x-2" data-card-row="Return on cash">
            <dt className="text-ink-700">
              Return on the cash you put in
              {demo && <DemoTag className="ml-1.5" />}
            </dt>
            <dd className={`tabular font-bold ${lossText(deal.profit)}`} data-card-roi>{Math.round(deal.roi * 100)}%</dd>
          </div>
        )}
        {resale.note && (
          <p className="text-xs text-ink-500 sm:col-span-2" data-card-row="Resale note">
            <span className="font-semibold text-ink-700">{resale.label}:</span> <span data-resale-note>{resale.note}</span>
          </p>
        )}
        {/* The owner's decision (2026-11-28): a cost below the typical range is allowed, and said plainly here. */}
        {deal.costsBelowTypical && deal.costsBelowTypical.length > 0 && (
          <p className="text-sm font-semibold text-thin sm:col-span-2" data-card-below-typical>
            Your cost is below the typical range for this work: {belowTypicalWords(deal.costsBelowTypical)}.
          </p>
        )}
        <p className="text-xs text-ink-500 sm:col-span-2">
          {label} · the profit is after buying and selling costs, loan interest and holding costs, before tax
        </p>
      </dl>
      {editable && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ink-200 pt-4 text-sm" data-as-analyzed>
          {changed ? (
            <>
              <span className="text-ink-700">
                As analyzed: <span className="font-bold text-ink-950">{verdictShort(analysed.verdict)}</span> · {money(analysed.profit)} profit at {money(analysed.purchasePrice)} · offer up to {analysed.maxAllowableOffer < 0 ? "none" : money(wholeOffer(analysed.maxAllowableOffer))}
                {demo && <DemoTag className="ml-2 align-middle" />}
              </span>
              <button type="button" className="btn-secondary px-3 py-1.5 text-xs sm:ml-auto" onClick={onReset} data-studio-reset>
                Reset to the analysis
              </button>
            </>
          ) : (
            <span className="text-ink-500">{own ? "Worked on your resale value. Change the price, the timeline, the assumptions or the renovation below to work the deal again." : "The analysis' own numbers. Change the price, the timeline, the assumptions or the renovation below to work the deal again."}</span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The way through a result, in three steps (2026-12-01, the owner's design): check the deal, plan the renovation,
 * review and save. Each step jumps to a part the page already has (the deal, the renovation budget, the save); the step
 * last chosen is marked, and the last is ticked once the deal is saved, as long as the screen holds what was saved (a
 * dragged price or any change since saving takes the tick away until it is saved or put back). Nothing new is worked
 * out here.
 */
function ResultSteps({ at, saved, unsaved, onGo }: { at: 1 | 2 | 3; saved: boolean; unsaved: boolean; onGo: (step: 1 | 2 | 3) => void }) {
  // The design's "Your next 3 steps" (2026-12-01): each step says what it is for and what pressing it does.
  const steps: { n: 1 | 2 | 3; label: string; copy: string; action: string; note: string | null }[] = [
    { n: 1, label: "Check the deal", copy: "Confirm the price, the resale and the financing.", action: "See the deal card", note: null },
    { n: 2, label: "Plan the renovation", copy: "Choose a plan, then adjust the scope and costs.", action: "Open renovation budget", note: null },
    { n: 3, label: "Review & save", copy: "Check the resale, the downside and open issues.", action: "Review the scenario", note: unsaved ? "Saved: your changes are not" : saved ? "Saved to My deals" : "Keep it in My deals" },
  ];
  return (
    <nav aria-labelledby="result-steps-title" className="rounded-[14px] border border-ink-200 bg-white p-4 sm:p-5 print:hidden" data-result-steps>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="result-steps-title" className="text-[17px] font-bold tracking-tight text-ink-950">
          Your next 3 steps
        </h2>
        <p className="text-xs text-ink-500">Start anywhere. Your numbers stay with you.</p>
      </div>
      <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {steps.map((s) => {
          const current = s.n === at;
          const done = s.n === 3 && saved && !unsaved;
          const changes = s.n === 3 && unsaved;
          return (
            <li key={s.n}>
              <button
                type="button"
                onClick={() => onGo(s.n)}
                aria-current={current ? "step" : undefined}
                aria-label={`Step ${s.n}: ${s.label}. ${s.action}.${s.note ? ` ${s.note}.` : ""}`}
                className={`group flex h-full w-full items-start gap-3 rounded-[12px] border px-3.5 py-3 text-left transition-colors duration-200 motion-reduce:transition-none ${current ? "border-ink-950 bg-[#fbfcfb]" : "border-ink-200 bg-white hover:border-ink-400"}`}
                data-result-step={s.n}
                data-result-step-saved={s.n === 3 ? (changes ? "changes" : saved ? "saved" : "no") : undefined}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-good text-white" : current ? "bg-ink-950 text-white" : "bg-[#eef2ef] text-ink-700"}`}
                  aria-hidden
                  data-result-step-tick={done ? "" : undefined}
                >
                  {done ? <Icon name="check" className="h-3.5 w-3.5" strokeWidth={3} /> : s.n}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink-950">{s.label}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-ink-500">{s.copy}</span>
                  <span className="mt-1.5 block text-xs font-semibold text-ink-950 underline decoration-ink-300 underline-offset-2 group-hover:decoration-ink-950" data-result-step-action>
                    {s.action}
                  </span>
                  {s.note && (
                    <span className={`mt-1 block truncate text-xs ${changes ? "font-semibold text-thin" : done ? "font-semibold text-good" : "text-ink-500"}`} data-result-step-note>
                      {s.note}
                    </span>
                  )}
                </span>
                <Icon name="chevron-right" className="mt-1 h-4 w-4 shrink-0 text-ink-400" />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Where to go from the end of a part of the result (the design's follow-on links, 2026-12-01): back a step and on to
 * the next, so the three steps can be walked through without scrolling back to the top.
 */
function GuideFollowup({ back, next }: { back: { label: string; go: () => void }; next: { label: string; go: () => void } }) {
  return (
    <nav aria-label="Continue the deal review" className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-200 pt-5 print:hidden" data-guide-followup>
      <button type="button" onClick={back.go} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-700 hover:text-ink-950" data-guide-back>
        <Icon name="chevron-left" className="h-4 w-4" />
        {back.label}
      </button>
      <button type="button" onClick={next.go} className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm" data-guide-next>
        {next.label}
        <Icon name="chevron-right" className="h-4 w-4" />
      </button>
    </nav>
  );
}

/** Four tabs in the design's style; the keyboard's arrow keys move between them. */
function Tabs({ id, tabs, active, onChange }: { id: string; tabs: { key: TabKey; label: string; count?: number }[]; active: TabKey; onChange: (key: TabKey) => void }) {
  return (
    <div role="tablist" aria-label="Parts of the analysis" className="flex scroll-mt-36 gap-7 overflow-x-auto border-b border-ink-200">
      {tabs.map((t, i) => (
        <button
          key={t.key}
          id={`${id}-${t.key}`}
          role="tab"
          type="button"
          aria-selected={active === t.key}
          aria-controls={`${id}-${t.key}-panel`}
          tabIndex={active === t.key ? 0 : -1}
          data-tab={t.key}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => {
            const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
            if (to === undefined) return;
            e.preventDefault();
            const next = tabs[to % tabs.length];
            onChange(next.key);
            document.getElementById(`${id}-${next.key}`)?.focus();
          }}
          className={`-mb-px flex items-center whitespace-nowrap border-b-2 px-0.5 pb-3.5 text-sm transition-colors ${active === t.key ? "border-orange font-bold text-ink-950" : "border-transparent font-medium text-ink-500 hover:text-ink-900"}`}
        >
          {t.label}
          {typeof t.count === "number" && t.count > 0 && <span className="ml-1.5 rounded bg-[#fff0d8] px-1.5 py-0.5 text-xs text-[#aa792b]">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * One analysis, as the design lays it out: the house, its photos and the purchase decision, the asking price beside
 * the most to offer, then Overview, Renovation plan, Comparable sales and Risk check. Every honesty mark the report
 * carries (DEMO, est., where each fact came from) is kept where it was.
 */
export function ResultView(p: ResultViewProps) {
  const { demo, untested } = p;
  // An old deal's stored sentences in today's words, so one card never says a negative offer beside "no price works"
  // (lib/engine/deal.ts inTodaysWords: display only, the figures and the stored row stay as they are).
  const report = useMemo(() => inTodaysWords(p.report), [p.report]);
  // Where the work came from: no photos read for a deal finder home (Report.noPhotos) is the repair chosen there. The
  // mark is read as it may be kept (a saved deal is the browser's copy): one of the three repairs, whatever came.
  const noPhotos = useMemo(() => keptNoPhotos(report.noPhotos, report.subject?.condition), [report]);
  const conditionFrom: ConditionFrom = noPhotos ? "choice" : p.conditionFrom;
  // No sold prices: the result is worked on the person's own resale value, or (pending) has none yet.
  const own = p.own ?? null;
  const pending = needsResale(report.deal);
  // Deal Studio: the deal worked again in the browser as the person changes the price, the timeline, the assumptions
  // or (where the result has a plan) the renovation scope.
  const studio = useStudio(report, demo, p.scenario, p.plan);
  // Where there is a renovation advisor, it is the first tab and opens first, as in the design (the scope is the core
  // of the deal); otherwise the full deal math.
  const [tab, setTab] = useState<TabKey>(studio.advisor || pending ? "plan" : "overview");
  const tabsId = useId();
  // The part of the result the page is at, for the bar that stays in view (components/report/comps-summary.tsx
  // SectionBar): the deal, the rooms, or the tab that is open once the tabs are reached.
  const [section, setSection] = useState<SectionKey>("deal");
  const panel = (key: TabKey) => ({ id: `${tabsId}-${key}-panel`, role: "tabpanel", "aria-labelledby": `${tabsId}-${key}`, tabIndex: 0, hidden: tab !== key, "data-panel": key });
  const shown = studio.shown;
  // What the analysed price is: the listing's asking price, or (Quick numbers, which passes priceWhat) one typed.
  const priceKind: "asking" | "entered" = p.priceWhat ? "entered" : "asking";
  // A step of the deal line jumps to what it is about: the price field, or a tab. The place lands with a ring that
  // fades (app/globals.css .rf-land); the scrolling is smooth unless the person asked for less motion (the page's own
  // scroll-behavior).
  const go = useCallback(
    (to: LineJump) => {
      // `show` is scrolled to; `ring` takes the ring.
      const land = (show: Element | null | undefined, ring: Element | null | undefined, block: ScrollLogicalPosition) => {
        show?.scrollIntoView({ block });
        if (!ring) return;
        ring.classList.remove("rf-land");
        // Reading the box restarts the ring when the same place is jumped to twice.
        void (ring as HTMLElement).offsetWidth;
        ring.classList.add("rf-land");
      };
      if (to === "price") {
        const field = document.getElementById("studio-purchase");
        const lab = field?.closest("[data-offer-lab]");
        land(lab, lab, "center");
        field?.focus({ preventScroll: true });
        return;
      }
      // The person's own resale value (no sold prices): the field it is entered in, right under the deal.
      if (to === "resale") {
        const field = document.getElementById("own-resale");
        const card = field?.closest("[data-own-resale]");
        land(card, card, "center");
        field?.focus({ preventScroll: true });
        return;
      }
      setTab(to);
      setSection(to);
      // After the tab's panel is shown: the tabs come to the top of the screen, the panel under them takes the ring.
      requestAnimationFrame(() => {
        const tabButton = document.getElementById(`${tabsId}-${to}`);
        tabButton?.focus({ preventScroll: true });
        land(tabButton?.closest('[role="tablist"]'), document.getElementById(`${tabsId}-${to}-panel`), "start");
      });
    },
    [tabsId],
  );
  // The bar's jumps: the four tabs go through `go` (the one tab system); the deal and the rooms are parts of the page.
  const goSection = useCallback(
    (key: SectionKey) => {
      if (key === "deal" || key === "rooms") {
        const el = document.querySelector<HTMLElement>(key === "deal" ? "[data-verdict-card]" : "[data-renovation-section]");
        el?.scrollIntoView({ block: "start" });
        el?.focus({ preventScroll: true });
        setSection(key);
        return;
      }
      go(key);
    },
    [go],
  );
  // The current part follows the scrolling: the last of the deal, the rooms and the tabs whose top has passed under the
  // bar. (Read on scroll, throttled to a frame: three boxes, no observer to keep in step with the tabs.)
  const readSection = useCallback(() => {
    // A part is reached when its top has passed under the bar (the jumps stop a little under it: scroll-mt-36).
    const line = 200;
    const top = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
    const tabs = top(`[role="tablist"][aria-label="Parts of the analysis"]`);
    const rooms = top("[data-renovation-section]");
    // A short last panel cannot be scrolled up to the bar: at the bottom of the page the tabs are where the page is.
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    setSection((was) => {
      const next: SectionKey = tabs <= line || (atBottom && tabs < window.innerHeight) ? tab : rooms <= line ? "rooms" : "deal";
      return next === was ? was : next;
    });
  }, [tab]);
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          readSection();
        });
    };
    // The first read in the next frame too, as a scroll's would be.
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [readSection]);
  // The step the three steps mark: their own, set by their clicks (the scrolling moves the bar above, never the step).
  // On first load it follows what opens: a saved scenario is at "Review & save", the renovation budget at step 2, else
  // step 1; and the scenario bar already in view (a short result) is at step 3.
  const [stepAt, setStepAt] = useState<1 | 2 | 3>(() => (p.scenario ? 3 : tab === "plan" ? 2 : 1));
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const bar = document.querySelector("[data-scenario-bar]")?.getBoundingClientRect();
      if (bar && bar.top < window.innerHeight && bar.bottom > 0) setStepAt(3);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // The three steps' jumps: the deal, the renovation budget, and "Review & save your deal" at the foot of the result
  // (with the scenario bar in it; the Save button at the top where there is none). The step is kept in the address
  // (#check-the-deal, #plan-the-renovation, #review-and-save), so a reload opens on it; replaced, not pushed: Back
  // leaves the page as before.
  const goStep = useCallback(
    (step: 1 | 2 | 3) => {
      setStepAt(step);
      keepHash(STEP_HASH[step]);
      if (step === 1) return goSection("deal");
      if (step === 2) return go("plan");
      const review = document.querySelector<HTMLElement>("[data-review-section]");
      const bar = document.querySelector<HTMLElement>("[data-scenario-bar]");
      const target = review ?? bar ?? document.querySelector<HTMLElement>("[data-result-title]");
      target?.scrollIntoView({ block: "start" });
      // The focus goes with it, as steps 1 and 2 take it to the deal and to the tab.
      review?.focus({ preventScroll: true });
      const ring = bar ?? review;
      if (ring) {
        ring.classList.remove("rf-land");
        void ring.offsetWidth;
        ring.classList.add("rf-land");
      }
      // Where nothing scrolls (the bar in view already), no scroll comes to move the bar above: it is read once here,
      // so it names the panel shown.
      requestAnimationFrame(readSection);
    },
    [go, goSection, readSection],
  );
  // "Test the downside" (the design's follow-on link): the deal math, at its stress test.
  const goDownside = useCallback(() => {
    keepHash(DOWNSIDE_HASH);
    go("overview");
    requestAnimationFrame(() => {
      const grid = document.querySelector<HTMLElement>("[data-sensitivity]");
      grid?.scrollIntoView({ block: "center" });
      if (grid) {
        grid.classList.remove("rf-land");
        void grid.offsetWidth;
        grid.classList.add("rf-land");
      }
    });
  }, [go]);
  // "Test timeline and costs" (the deal card's link): the timeline card under the price, its slider focused. Step 1's.
  const goTimeline = useCallback(() => {
    keepHash(STEP_HASH[1]);
    const card = document.querySelector<HTMLElement>("[data-timeline-card]");
    if (!card) return go("price");
    card.scrollIntoView({ block: "center" });
    card.classList.remove("rf-land");
    void card.offsetWidth;
    card.classList.add("rf-land");
    document.getElementById("studio-months")?.focus({ preventScroll: true });
  }, [go]);
  // A tab chosen by a follow-on link, kept in the address like the steps.
  const goTab = useCallback(
    (to: TabKey) => {
      keepHash(TAB_HASH[to]);
      go(to);
    },
    [go],
  );
  // Every other way to a part keeps the address in step too: the tabs themselves, the bar above, and the deal card's
  // and the comps' links (the price and the resale are step 1's).
  const chooseTab = useCallback((to: TabKey) => {
    keepHash(TAB_HASH[to]);
    setTab(to);
  }, []);
  const barGo = useCallback(
    (key: SectionKey) => {
      keepHash(key === "deal" ? STEP_HASH[1] : key === "rooms" ? ROOMS_HASH : TAB_HASH[key]);
      goSection(key);
    },
    [goSection],
  );
  const jump = useCallback(
    (to: LineJump) => {
      keepHash(to === "price" || to === "resale" ? STEP_HASH[1] : TAB_HASH[to]);
      go(to);
    },
    [go],
  );
  // An address that names a step, a part or the downside goes there: when the page is opened on it (a reload, a link),
  // once the page is drawn, and when only the name changes on the open page (a link to another step pasted into the
  // same tab). Each is followed once per page load (usedHashes): a result opened later on the same page starts at its
  // own top. The page's own jumps replace the name without a hashchange, so they are not followed twice.
  const follow = useCallback(
    (name: string) => {
      usedHashes.add(`${window.location.pathname}#${name}`);
      const step = (Object.keys(STEP_HASH) as unknown as ("1" | "2" | "3")[]).find((k) => STEP_HASH[Number(k) as 1 | 2 | 3] === name);
      if (step) return goStep(Number(step) as 1 | 2 | 3);
      const part = (Object.keys(TAB_HASH) as TabKey[]).find((k) => TAB_HASH[k] === name);
      if (part) return go(part);
      if (name === ROOMS_HASH) return goSection("rooms");
      if (name === DOWNSIDE_HASH) goDownside();
    },
    [goStep, go, goSection, goDownside],
  );
  useEffect(() => {
    const onHash = () => {
      const name = window.location.hash.slice(1);
      if (ourHash(name)) follow(name);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [follow]);
  // The address this result was opened on, read once: kept here, so the development double mount (which runs the
  // clean-up below in between) still goes there.
  const arrival = useRef<string | null>(null);
  useEffect(() => {
    if (arrival.current === null) arrival.current = window.location.hash.slice(1);
    const name = arrival.current;
    if (!ourHash(name)) return;
    // Already followed or written on this page load (the last result's step, or Back to a deal left on a step): the
    // result opens at its top, and the address says so.
    if (usedHashes.has(`${window.location.pathname}#${name}`)) {
      if (window.location.hash.slice(1) === name) keepHash(null);
      return;
    }
    const frame = requestAnimationFrame(() => follow(name));
    return () => cancelAnimationFrame(frame);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A result that goes (a new analysis, a new run) takes its step out of the address with it. Only on the same page:
  // when the page itself is left, the address is already the next page's.
  useEffect(() => {
    const path = window.location.pathname;
    return () => {
      if (window.location.pathname === path && ourHash(window.location.hash.slice(1))) keepHash(null);
    };
  }, []);
  // The rooms' AI pictures: those the deal keeps, and those made on this screen (kept with the deal when it is saved).
  const [pictureList, setPictureList] = useState<PictureRef[]>(p.pictures?.list ?? []);
  const [pictureAllowance, setPictureAllowance] = useState<PictureAllowance | null>(p.pictures?.allowance ?? null);
  // Export (Deal Studio part 3): the numbers on the screen, with their marks; built only when the button is pressed.
  // The deal's own name (its address, as My deals shows it), not the page heading ("This house" on Check a house).
  const exportTitle = p.save?.kind === "new" ? dealTitle(p.save.payload) : p.title;
  const buildExport = () =>
    buildDealExport({
      title: exportTitle,
      source: p.listing?.url || null,
      report,
      demo,
      demoKind: p.conditionFrom === "record" ? "quick" : "analysis",
      untested,
      own: own ? { resale: own.resale, why: own.why, quick: own.quick } : null,
      analysisEstimate: studio.advisor ? studio.advisor.base.analysisEstimated : resaleIsEstimate(report.deal),
      assessment: p.assessment ?? null,
      plan: p.plan ?? null,
      pictures: pictureList.map((r) => ({ room: r.room, mode: r.mode, work: r.work, madeAt: r.madeAt })),
      scenario:
        studio.changed && studio.inputs && studio.live
          ? {
              inputs: studio.inputs,
              live: studio.live,
              shown: shown.deal,
              advisor: studio.advisor
                ? {
                    approach: studio.advisor.approach,
                    choices: studio.advisor.state.choices,
                    crewPct: studio.advisor.state.crewPct,
                    costs: studio.advisor.state.costs,
                    resale: studio.advisor.state.resale,
                    lines: studio.advisor.now.cost.lines,
                    addons: studio.advisor.now.cost.addons,
                    estimate: scopeResaleIsEstimate(studio.advisor.base, studio.advisor.state),
                    reviewOpen: studio.advisor.state.reviewOpen,
                  }
                : null,
            }
          : null,
      exportedAt: new Date(),
    });
  // A new result once saved: the deal it became, and the scenario it holds (null: the analysis' own numbers).
  const [savedAs, setSavedAs] = useState<{ id: string; kept: OpenScenario | null; pictures?: string[] } | null>(p.save?.kind === "new" && p.save.kept ? { id: p.save.kept, kept: null, pictures: [] } : null);
  // What the scenario bar's Save last kept, for the deal it kept it in (the three steps' tick follows it).
  const [barHeld, setBarHeld] = useState<{ dealId: string; held: OpenScenario | null } | null>(null);
  const savedId = p.save?.kind === "saved" ? p.save.dealId : (savedAs?.id ?? null);
  const held = barHeld && barHeld.dealId === savedId ? barHeld.held : p.save?.kind === "saved" ? (p.scenario ?? null) : (savedAs?.kept ?? null);
  // Saved, and the screen holds something else (a dragged price, any change since saving): the scenario bar says
  // "Changes since saving", and step 3 says the changes are not saved (components/report/studio.tsx SaveScenarioButton).
  const unsavedChanges = !!savedId && studio.editable && !!studio.inputs && !!studio.analysed && !studio.holds(held);
  const pictureKit: PictureKit | undefined = p.pictures
    ? {
        enabled: p.pictures.enabled,
        list: pictureList,
        add: (ref) => setPictureList((now) => [...now.filter((r) => r.id !== ref.id), ref]),
        // Where the page above holds the month's count (New analysis, across analyses), it is the one shown: a picture
        // landing after this result replaced another brings it up to date here too.
        allowance: p.pictures.onAllowance ? p.pictures.allowance : pictureAllowance,
        setAllowance: (a) => {
          setPictureAllowance(a);
          p.pictures?.onAllowance?.(a);
        },
        // A saved deal (or this result once saved) keeps a new picture at once; before saving, Save keeps them.
        dealId: p.save?.kind === "saved" ? p.save.dealId : (savedAs?.id ?? null),
        resultId: p.pictures.resultId ?? null,
        // The pictures the save took (those on the screen when it was pressed): the deal holds them already.
        inDeal: savedAs?.pictures,
      }
    : undefined;
  const Title = p.titleAs ?? "h2";
  const subject = report.subject;
  const subtitle = p.subtitle ?? houseLine(subject, p.sources, demo);
  // Where the listing and the public record disagree, the result says so before anything else (as the Overview and
  // the landing page promise); the flag stays in Risk check too.
  const differs = report.riskFlags.filter((f) => f.code === "RECORD_DIFFERS");
  // Quick numbers with a renovation figure typed: the engine flags a condition-priced renovation only when no figure
  // was given (lib/engine/evaluate.ts, REHAB_FROM_CONDITION), so a saved deal knows it too, without the figure itself.
  const rehabGiven = typeof p.rehabTyped === "number" || !report.riskFlags.some((f) => f.code === "REHAB_FROM_CONDITION");
  const tabs: { key: TabKey; label: string; count?: number }[] = studio.advisor
    ? [
        { key: "plan", label: "Renovation budget" },
        { key: "comps", label: "Resale & comps" },
        { key: "overview", label: "Deal math" },
        { key: "risk", label: "Property checks", count: report.riskFlags.length },
      ]
    : [
        { key: "overview", label: "Deal math" },
        { key: "plan", label: "Renovation budget" },
        { key: "comps", label: "Resale & comps" },
        { key: "risk", label: "Property checks", count: report.riskFlags.length },
      ];

  return (
    <section className="space-y-6" data-result>
      {p.back && (
        <Link href={p.back.href} className="inline-flex items-center gap-1.5 text-sm text-ink-500 hover:text-ink-950">
          <Icon name="chevron-left" className="h-4 w-4" />
          {p.back.label}
        </Link>
      )}
      {/* The title and the actions on one row from a laptop up (2026-12-01, the design's header): a long address wraps
          beside the actions instead of pushing them onto a row of their own. */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between" data-result-header>
        <div className="min-w-0 lg:min-w-[16rem] lg:flex-1">
          <Title className="text-[26px] font-bold leading-tight tracking-[-0.04em] text-ink-900 sm:text-[30px]" data-result-title>
            {p.title}
          </Title>
          {subtitle && (
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-500" data-result-subtitle>
              <Icon name="pin" className="h-4 w-4" />
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden lg:max-w-[58%] lg:shrink-0 lg:justify-end" data-result-actions>
          <ExportControls build={buildExport} fileName={() => exportFileName(exportTitle, new Date())} />
          {p.save?.kind === "new" && <SaveDealButton kept={p.save.kept} payload={pictureList.length ? { ...p.save.payload, pictures: pictureList } : p.save.payload} scenario={studio.changed ? studio.toSave() : null} current={studio.inputs ? { inputs: studio.inputs, advisor: studio.advisor ? studio.advisor.state : null } : null} onSaved={(id, kept) => setSavedAs({ id, kept, pictures: pictureList.map((r) => r.id) })} />}
          {p.actions}
        </div>
      </div>
      {p.beneath}

      {/* The parts of the result, in view while the page scrolls (2026-11-30): the comps and the rest are one press away. */}
      <SectionBar current={section} onGo={barGo} />

      {/* What the numbers are, said once at the top. Made-up sales (a deployment with no data provider): DEMO. No sold
          prices for this house: that, and why. A result on real sold prices has no note here (2026-11-30): how solid
          its comparable sales are is said on the resale itself, in the deal line and with the comps under it. */}
      {demo ? <DemoBanner kind={p.conditionFrom === "record" ? "quick" : "analysis"} why={p.fallbackWhy} /> : own ? <NoSalesNote why={own.why} quick={own.quick} worked={!pending} /> : null}
      <OlderCopyNote listing={p.listing} priceUsed={report.deal.purchasePrice} canChangePrice={studio.editable} />

      {/* The design's "Your next 3 steps" (2026-12-01), first under the house: where to start, and where each step is. */}
      <ResultSteps at={stepAt} saved={!!savedId} unsaved={unsavedChanges} onGo={goStep} />

      {/* The neighborhood first (2026-12-01, the owner): the top price here for a home this size, and the market's way. */}
      <NeighborhoodCard report={report} market={p.listing?.market ?? null} zipMarket={p.zipMarket ?? null} resale={shown.deal.arv} demo={demo} untested={untested} />

      <VerdictCard report={shown} analysed={report.deal} studio={studio} onReset={studio.reset} demo={demo} untested={untested} targetSet={p.targetSet ?? false} priceKind={priceKind} go={jump} onTimeline={goTimeline} />

      {/* Right under the deal: the sold homes its resale rests on (the owner, 2026-11-30: "dont see comps that use to be
          there"); where there are none, that, why, and the field for the person's own resale value. */}
      {own ? (
        <OwnResaleCard resale={own.resale} why={own.why} quick={own.quick} saving={own.saving} onSet={(value) => own.set(value, p.save?.kind === "saved" ? p.save.dealId : (savedAs?.id ?? null))} />
      ) : (
        <CompsSummary report={report} careful={shown.deal.careful} resale={shown.deal.arv} data={p.data} demo={demo} untested={untested} onSeeAll={() => jump("comps")} />
      )}

      {!pending && <OfferLab studio={studio} report={report} demo={demo} untested={untested} priceWhat={p.priceWhat ?? "What the listing asks"} listing={p.priceWhat ? null : p.listing} zipMarket={p.zipMarket ?? null} />}
      {/* The design's "Time is money" card (2026-12-01): the one timeline, under the price it is worked with. */}
      {!pending && <TimelineCard studio={studio} report={report} demo={demo} untested={untested} />}
      {/* No box of reasons under the verdict (the owner, 2026-11-30: "don't show this banner and don't show anything like
          that"). Why a verdict is not a GO is said where it belongs: weak comparable sales on the resale's confidence, a
          resale typed above the fully renovated value in the card's resale note, the person's own number in its card. */}
      {differs.map((f, i) => (
        <div key={i} className="flex gap-3 rounded-[14px] border border-[#f0dcb4] bg-[#fff8ea] p-4 text-sm leading-relaxed text-ink-900" data-record-differs>
          <Icon name="alert" className="mt-0.5 h-5 w-5 shrink-0 text-tight" />
          <p>{f.message}</p>
        </div>
      ))}

      <section className="scroll-mt-36 rounded-[14px] border border-ink-200 bg-white p-5 outline-none sm:p-7" data-renovation-section tabIndex={-1}>
        <p className="kicker text-ink-500">See the renovation</p>
        <h3 className="mt-3 text-[24px] font-bold tracking-[-0.04em] text-ink-950">The numbers. And the house.</h3>
        {p.assessment && p.assessment.rooms.length > 0 ? (
          <>
            <p className="mt-1 text-sm text-ink-500">Room by room: what the photos show, the looks each room could have, and what each look does to the deal.</p>
            <RoomViews assessment={p.assessment} previews={p.previews ?? []} photosUsed={p.photosUsed} photoSources={p.photoSources} studio={studio} plan={p.plan} demo={demo} untested={untested} savedDeal={p.save?.kind === "saved"} pictures={pictureKit} />
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-500">{conditionFrom === "photos" ? "Your photos, and what was read from them; the plan is under Renovation budget." : conditionFrom === "choice" ? "No photos were read for this one: the work is the repair you chose in the deal finder; the plan is under Renovation budget." : "No photos were read for this one: the condition comes from the property record."}</p>
            <div className="mt-5">
              {noPhotos ? (
                <NoPhotosPanel repair={noPhotos.repair} why={p.noPhotos?.why} onAddPhotos={p.noPhotos?.onAddPhotos} again={p.noPhotos?.onAddPhotos ? null : againHref(p.listing, report, noPhotos.repair)} />
              ) : (
                <PhotoPanel previews={p.previews} photosUsed={p.photosUsed} assessment={p.assessment} conditionFrom={conditionFrom} />
              )}
            </div>
          </>
        )}
      </section>

      <Tabs id={tabsId} tabs={tabs} active={tab} onChange={chooseTab} />

      <div {...panel("overview")} className="space-y-8">
        <h3 className="hidden text-xl font-bold text-ink-950 print:block">Deal math</h3>
        <div className="flex gap-4 rounded-[14px] border border-[#f4d9cd] bg-[#fff1ea] p-5">
          <Icon name="sparkle" className="mt-0.5 h-6 w-6 text-[#b9411d]" />
          <div>
            <p className="font-bold text-ink-900" data-deciding>
              {shown.deal.decidingFactor}
            </p>
            {p.plan?.finishAdvice && <p className="mt-1.5 text-sm leading-relaxed text-ink-700">{p.plan.finishAdvice}</p>}
          </div>
        </div>
        {/* The costs, the profit and the stress test rest on the resale: without one there is no table to show. */}
        {pending ? (
          <p className="card p-5 text-sm leading-relaxed text-ink-700" data-math-needs-resale>
            The full deal math (every cost, the profit and what happens if the resale drops or the work runs over) needs your resale value. Enter it at the top of the page.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <DealTable report={shown} demo={demo} untested={untested} />
            <Sensitivity report={shown} demo={demo} untested={untested} />
          </div>
        )}
        {studio.changed && (
          <p className="text-sm text-ink-500" data-narrative-as-analyzed>
            The reasons below are the analysis&apos; own, at its price ({money(report.deal.purchasePrice)}) and its assumptions.
          </p>
        )}
        <Narrative report={report} demo={demo} />
        {p.listing && (
          <div className="space-y-2">
            <h3 className="text-[17px] font-bold tracking-tight text-ink-900">What the listing says</h3>
            <ListingCard listing={p.listing} />
          </div>
        )}
        {p.photosUsed && (
          <p className="text-sm text-ink-500" data-photos-used>
            Looked at {p.photosUsed.uploaded + p.photosUsed.fromListing} photos
            {p.photosUsed.uploaded ? ` · ${p.photosUsed.uploaded} uploaded` : ""}
            {p.photosUsed.fromListing ? ` · ${p.photosUsed.fromListing} from the listing` : ""}
            {p.photosUsed.failed ? ` · ${p.photosUsed.failed} could not be fetched` : ""}
            {p.photosUsed.leftOut ? ` · ${p.photosUsed.leftOut} left out to stay under the size the photo reading takes` : ""}.
          </p>
        )}
        <GuideFollowup back={{ label: "Back to review", go: () => goStep(3) }} next={{ label: "Next: property checks", go: () => goTab("risk") }} />
      </div>

      <div {...panel("plan")} className="space-y-8">
        <h3 className="hidden text-xl font-bold text-ink-950 print:block">Renovation budget</h3>
        {studio.advisor && <AdvisorPanel studio={studio} report={report} demo={demo} untested={untested} />}
        {/* No photos read: there is no reading to show (the note at the top says what the work is instead). */}
        {p.assessment && !noPhotos && <AssessmentView assessment={p.assessment} />}
        {studio.advisor ? null : p.plan ? (
          <PlanView plan={p.plan} demo={demo} untested={untested} costOnly={!!own} choice={noPhotos?.repair} />
        ) : own?.quick ? (
          <div className="card p-5 text-sm leading-relaxed text-ink-700" data-plan-none>
            No photos were read for these numbers, so there is no room-by-room plan. The deal uses the renovation you entered plus a reserve for what photos cannot show: {money(shown.deal.rehabWithReserve)} in all.
          </div>
        ) : (
          <div className="card p-5 text-sm leading-relaxed text-ink-700" data-plan-none>
            {rehabGiven ? (
              <>
                No photos were read for this one, so there is no room-by-room plan. The deal uses the renovation you entered
                {typeof p.rehabTyped === "number" ? `, ${money(p.rehabTyped)},` : ""} plus a reserve for what photos cannot show: {money(shown.deal.rehabWithReserve)} in all{studio.changed && Math.abs(shown.deal.rehabWithReserve - report.deal.rehabWithReserve) >= 0.5 ? ` with your reserve (as analyzed ${money(report.deal.rehabWithReserve)})` : ""}. From the condition on record it would be {money(report.rehab.low)} to {money(report.rehab.high)}, likely {money(report.rehab.likely)}.
              </>
            ) : (
              <>
                No photos were read for this one, so there is no room-by-room plan. The renovation is priced from the condition on record: {money(report.rehab.low)} to {money(report.rehab.high)}, likely {money(report.rehab.likely)}.
                {report.rehabPrices && (
                  <span className="mt-2 block" data-quick-prices>
                    That is the price list&apos;s jobs for a house in this condition ({REPAIR_RECIPES[report.subject.condition].words}), at {pricesWords(report.rehabPrices)} from RenoFlip&apos;s price list (updated {listDay(report.rehabPrices.updatedAt)}), not a quote for this house.
                    {report.rehabPrices.shared ? ` The outside (exterior, roof, windows, yard) is left out: usually the association's.` : ""}
                    {report.rehabPrices.area ? ` ${areaWords(report.rehabPrices.area)}` : report.rehabPrices.inRegion === false ? " This house is outside that area: adjust the renovation." : ""}
                  </span>
                )}
              </>
            )}
            {demo && <DemoTag className="ml-2" />}
          </div>
        )}
        <GuideFollowup back={{ label: "Back: check the deal", go: () => goStep(1) }} next={{ label: "Next: review & save", go: () => goStep(3) }} />
      </div>

      <div {...panel("comps")} className="space-y-8">
        <h3 className="hidden text-xl font-bold text-ink-950 print:block">Resale and comparable sales</h3>
        {own ? (
          <div className="space-y-4" data-comps-none>
            <div>
              <h3 className="text-[17px] font-bold tracking-tight text-ink-900">{own.quick ? "No sold homes were looked up for these numbers." : "There are no comparable sales for this house."}</h3>
              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-700">
                {own.quick ? "These are your own numbers: RenoFlip looked nothing up." : (own.why ?? "No sold prices could be found for it.")}{" "}
                {pending ? "So there is no resale value yet: enter the one you expect at the top of the page." : `The deal is worked on your resale value, ${money(shown.deal.arv)}, and nothing here checks it.`} RenoFlip shows no made-up sales in their place.
              </p>
            </div>
            {!own.quick && <SubjectLine subject={subject} sources={p.sources} conditionFrom={conditionFrom} demo={demo} record={undefined} noSales />}
          </div>
        ) : (
          <>
            <div className="space-y-4">
              <div>
                <h3 className="text-[17px] font-bold tracking-tight text-ink-900">See what supports the resale.</h3>
                <p className="mt-1 text-sm text-ink-500">The house as it was read, the value drawn from homes like it that sold, and every adjustment.</p>
              </div>
              <SubjectLine subject={subject} sources={p.sources} conditionFrom={conditionFrom} demo={demo} record={p.data?.name} />
              <ValueStats report={shown} demo={demo} untested={untested} analysed={studio.changed ? report.deal : undefined} />
            </div>
            {studio.advisor && <CompsForPlan studio={studio} report={report} demo={demo} untested={untested} />}
            {p.data && <SourceBlock data={p.data} />}
            <CompsTable report={report} demo={demo} untested={untested} />
          </>
        )}
        <GuideFollowup back={{ label: "Back to review", go: () => goStep(3) }} next={{ label: "Next: test the downside", go: goDownside }} />
      </div>

      <div {...panel("risk")} className="space-y-5">
        <h3 className="hidden text-xl font-bold text-ink-950 print:block">Property checks</h3>
        <div>
          <h3 className="text-[17px] font-bold tracking-tight text-ink-900">Check the details that change the deal.</h3>
          <p className="mt-1 text-sm text-ink-500">What came up in the listing, the photos and the record. Each one is worth an answer before you offer.</p>
        </div>
        <RiskFlags report={report} demo={demo} />
        <GuideFollowup back={{ label: "Back: test the downside", go: goDownside }} next={{ label: "Next: review & save", go: () => goStep(3) }} />
      </div>

      {/* Step 3, the design's "Review & save your deal" (2026-12-01): the last look (the evidence for the resale, the
          downside, the property checks) and, where the deal can be worked again, its numbers and the save. */}
      <section className="scroll-mt-36 rounded-[14px] border border-ink-200 bg-white p-5 outline-none sm:p-7 print:hidden" data-review-section tabIndex={-1} aria-labelledby="review-title">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-950 text-sm font-bold text-white" aria-hidden>
            3
          </span>
          <div>
            <h2 id="review-title" className="text-[22px] font-bold tracking-[-0.03em] text-ink-950">
              Review &amp; save your deal
            </h2>
            <p className="mt-0.5 text-sm text-ink-500">Take one last look at the assumptions and risks.</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[
            { key: "comps", icon: "home" as const, title: "Resale & comps", copy: own ? "Your resale value, and why there are no sold homes behind it." : "Check the evidence for your resale value.", onClick: () => goTab("comps") },
            { key: "downside", icon: "chart" as const, title: "Test the downside", copy: "Try a lower sale or higher costs.", onClick: goDownside },
            { key: "risk", icon: "shield" as const, title: "Property checks", copy: report.riskFlags.length ? `${report.riskFlags.length} to answer before you offer.` : "Nothing came up in the listing, the photos or the record.", onClick: () => goTab("risk") },
          ].map((c) => (
            <button key={c.key} type="button" onClick={c.onClick} className="group flex items-start gap-3 rounded-[12px] border border-ink-200 px-3.5 py-3 text-left transition-colors hover:border-ink-400" data-review-link={c.key}>
              <Icon name={c.icon} className="mt-0.5 h-5 w-5 shrink-0 text-ink-700" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-ink-950">{c.title}</span>
                <span className="mt-0.5 block text-xs leading-snug text-ink-500">{c.copy}</span>
              </span>
              <Icon name="chevron-right" className="mt-0.5 h-4 w-4 shrink-0 text-ink-400 group-hover:text-ink-950" />
            </button>
          ))}
        </div>
        {studio.editable ? (
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[12px] bg-[#f6f8f5] px-5 py-4" data-scenario-bar>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-500">Potential net profit{studio.changed ? " · your scenario" : ""}</p>
              <p className={`tabular text-2xl font-bold tracking-tight ${TONE[toneOf(dealStanding(shown.deal))].text}`} data-bar-profit>
                {money(shown.deal.profit)}
                {demo ? <DemoTag className="ml-2 align-middle" /> : untested && shown.deal.resaleChoice !== "mine" ? <EstMark className="ml-2" /> : null}
              </p>
              <StandingChip standing={dealStanding(shown.deal)} className="mt-1" />
            </div>
            <p className="text-sm text-ink-500 sm:max-w-sm" data-bar-note>
              {studio.advisor
                ? `Your price, your scope, your timeline and assumptions, in one place. ${own ? "The resale value is the one you entered." : studio.advisor.state.resale.basis === "analysis" ? "The resale value stays the analysis'." : "The resale is the one set under Renovation budget."}`
                : `Your price, your timeline, your assumptions, in one place. ${own ? "The resale value is the one you entered." : "The resale value stays the analysis'."}`}
            </p>
            <div className="sm:ml-auto">
              {p.save?.kind === "saved" ? (
                <SaveScenarioButton dealId={p.save.dealId} studio={studio} kept={p.scenario ?? null} onHeld={setBarHeld} />
              ) : savedAs ? (
                <SaveScenarioButton key={savedAs.id} dealId={savedAs.id} studio={studio} kept={savedAs.kept} onHeld={setBarHeld} />
              ) : p.save?.kind === "new" ? (
                <p className="text-sm text-ink-500" data-bar-save-hint>{studio.changed ? "Save the deal (top right) to keep this scenario." : "Save the deal (top right) to keep it."}</p>
              ) : null}
            </div>
          </div>
        ) : p.save?.kind === "new" && !savedAs ? (
          <p className="mt-5 text-sm text-ink-500" data-review-save-hint>
            Save the deal (top right) to keep it in My deals.
          </p>
        ) : null}
      </section>
    </section>
  );
}
