"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Report } from "@/lib/engine/types";
import { dealSentences, dealStanding, meetsTarget, offerGap, pendingSentences, priceWords, toneOf, toneWords, wholeOffer, type DealTone, type ResaleKind } from "@/lib/engine/deal-line";
import { lineView, offerTrack, snapOffer, trackAt, viewWords, type LineView, type LineViewKey } from "@/lib/engine/line-views";
import { Count } from "./count";
import { needsResale } from "@/lib/engine/own-resale";
import { confidenceSaid } from "@/lib/engine/confidence";
import { ConfidenceMark } from "./confidence";
import { DemoTag, EstMark, EstimateTag } from "@/components/ui/demo";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { TONE, ToneChip } from "@/components/ui/tone";
import { resaleIsEstimate, resaleWords } from "./resale";
import type { Studio } from "./studio";

const VIEW_KEYS: LineViewKey[] = ["base", "downside", "month"];

/** Why a view of the deal cannot be shown: said on the card beside its greyed-out chip. */
function chipWhy(k: LineViewKey): string {
  return k === "month" ? "+1 month: this deal cannot be worked again here." : k === "downside" ? "Downside: this deal keeps no stress test." : "";
}

/** Where a step of the line jumps to: the price field, one of the result's tabs, or (no sold prices) the field the
 *  person's own resale value is entered in. */
export type LineJump = "price" | "plan" | "comps" | "overview" | "risk" | "resale";

type Variant = "plain" | "offer" | "profit";

/**
 * One step of the line. On a wide card: its label, its number, then what stands under it. On a narrow one: a row, the
 * label and its notes on the left, the number on the right. A step with somewhere to go is a button (the whole step is
 * the target); on paper it is a plain figure, and the line is always its row (app/globals.css, print: stacked, the
 * card would not fit what is left of the first page).
 */
function Step({
  step,
  first = false,
  variant = "plain",
  tone,
  hatch = false,
  label,
  tags,
  value,
  amount,
  valueData,
  under,
  hint,
  onGo,
  row,
}: {
  step: string;
  first?: boolean;
  variant?: Variant;
  tone: DealTone;
  /** A coloured ground worked out on made-up sales is hatched (app/globals.css .demo-hatch): never a plain green. */
  hatch?: boolean;
  label: string;
  tags?: ReactNode;
  value: string;
  /** The figure as a number, where it counts to a new value as the offer moves (components/report/count.tsx). */
  amount?: number;
  /** Extra data attributes on the number (the walks and the print read them). */
  valueData?: Record<string, string>;
  under?: ReactNode;
  hint?: string;
  onGo?: () => void;
  /** The attributes the step carried on the card before the line (data-card-row and the like). */
  row?: Record<string, string>;
}) {
  const t = TONE[tone];
  const ground = variant === "offer" ? "bg-ink-950 text-white" : variant === "profit" ? `${t.soft} ${hatch ? "demo-hatch" : ""} text-ink-900` : "text-ink-900";
  const labelTone = variant === "offer" ? "text-[#c3ccd0]" : "text-ink-700";
  const valueTone = variant === "offer" ? "text-white" : variant === "profit" ? t.text : "text-ink-950";
  const body = (
    <>
      <span className="block min-w-0 @4xl:contents" data-line-meta>
        <span className={`flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] @4xl:order-1 ${labelTone}`} data-line-label>
          {label}
          {tags}
        </span>
        {under && <span className="mt-1.5 block space-y-1 @4xl:order-3 @4xl:mt-0" data-line-under>{under}</span>}
        {onGo && hint && (
          <span className={`mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold underline-offset-2 group-hover:underline group-focus-visible:underline @4xl:order-4 @4xl:mt-auto @4xl:pt-2 print:hidden ${variant === "offer" ? "text-[#c3ccd0] group-hover:text-white" : variant === "profit" ? "text-ink-700 group-hover:text-ink-950" : "text-ink-500 group-hover:text-ink-950"}`}>
            {hint}
            <Icon name="chevron-right" className="h-3 w-3" strokeWidth={2.2} />
          </span>
        )}
      </span>
      <strong className={`tabular shrink-0 text-right text-[22px] font-bold leading-tight tracking-[-0.045em] @4xl:order-2 @4xl:text-left @4xl:text-[24px] @5xl:text-[28px] @6xl:text-[32px] ${valueTone}`} data-line-value {...valueData}>
        {typeof amount === "number" && Number.isFinite(amount) ? (
          // A figure that moves with the offer counts to its new value (never on the first render, never with less
          // motion asked for, never in an automated browser: then it is simply the value).
          <span>
            <Count value={amount} format={money} />
          </span>
        ) : (
          // Keyed on what it says: a changed number is a new element, and settles in (never counts through others).
          <span key={value} className="rf-tick">
            {value}
          </span>
        )}
      </strong>
    </>
  );
  // The ground changes colour with the deal (the profit's green, amber or red) in a short fade, never a jump.
  const shape = `group relative flex h-full w-full items-center justify-between gap-3 p-4 text-left transition-colors duration-300 motion-reduce:transition-none @4xl:flex-col @4xl:items-stretch @4xl:justify-start @4xl:gap-1.5 @5xl:p-5 ${ground}`;
  return (
    <li className={`relative min-w-0 ${first ? "" : "border-t border-[#dce4de] @4xl:border-l @4xl:border-t-0"}`}>
      {!first && (
        <span aria-hidden data-line-connector className="absolute left-7 top-0 z-10 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-full border border-[#dce4de] bg-white text-ink-700 @4xl:left-0 @4xl:top-1/2 @4xl:-translate-x-1/2">
          <Icon name="arrow-down" className="h-3 w-3 @4xl:hidden" strokeWidth={2.4} />
          <Icon name="chevron-right" className="hidden h-3 w-3 @4xl:block" strokeWidth={2.4} />
        </span>
      )}
      {onGo ? (
        <button type="button" onClick={onGo} className={`${shape} transition-[filter,background-color] duration-150 hover:brightness-[0.97] ${variant === "offer" ? "hover:brightness-125" : ""}`} data-deal-step={step} {...row}>
          {body}
        </button>
      ) : (
        <div className={shape} data-deal-step={step} {...row}>
          {body}
        </div>
      )}
    </li>
  );
}

const small = "block text-xs leading-snug";

/**
 * What the line comes to (2026-12-01): the most to pay and still make the target, in a dark box of its own under the
 * line, with no arrow into it. The line is the deal at the price; this is the price for the deal. The owner read the
 * offer as a step of the line ("offer 430, put in 49, sell for 612, and still minus 120"): the loss is the asking
 * price's, and at the most to offer the deal makes its target.
 */
function OfferAnswer({ label, tags, value, under, hint, onGo, row }: { label: string; tags?: ReactNode; value: string; under: ReactNode; hint: string; onGo?: () => void; row?: Record<string, string> }) {
  const body = (
    <>
      <span className="block min-w-0">
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-[#c3ccd0]" data-line-label>
          {label}
          {tags}
        </span>
        <strong className="tabular mt-1 block text-[26px] font-bold leading-tight tracking-[-0.045em] text-white @5xl:text-[32px]" data-line-value>
          {/* Keyed on what it says: a changed number is a new element, and settles in. */}
          <span key={value} className="rf-tick">
            {value}
          </span>
        </strong>
      </span>
      <span className="block min-w-0 space-y-1 @2xl:max-w-[45%] @2xl:text-right" data-line-under>
        {under}
        {onGo && (
          <span className="inline-flex items-center gap-0.5 pt-1 text-[11px] font-semibold text-[#c3ccd0] underline-offset-2 group-hover:text-white group-hover:underline group-focus-visible:underline print:hidden">
            {hint}
            <Icon name="chevron-right" className="h-3 w-3" strokeWidth={2.2} />
          </span>
        )}
      </span>
    </>
  );
  const shape = "group mt-2 flex w-full flex-col gap-3 rounded-[12px] bg-ink-950 p-4 text-left text-white @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-6 @5xl:px-5";
  return onGo ? (
    <button type="button" onClick={onGo} className={`${shape} transition-[filter] duration-150 hover:brightness-125`} data-deal-step="offer" {...row}>
      {body}
    </button>
  ) : (
    <div className={shape} data-deal-step="offer" {...row}>
      {body}
    </div>
  );
}

/**
 * The deal in one line (2026-11-29): for sale at → put in → sells for about → you make about, then what it comes to:
 * the most to offer, in a box of its own under the line (2026-12-01, the owner: with "offer up to" inside the line, the
 * loss at the asking price read as the offer's: "offer 430, put in 49, sell for 612, and still minus 120"), then the
 * same thing as a sentence. Every figure is the deal's own (the result as analysed, or Deal Studio's live deal:
 * `deal` is what the card shows), so the line moves with the price, the plan and the timeline and nothing is worked
 * out here. The profit's colour is the arithmetic (lib/engine/deal-line.ts), not the verdict: the verdict stays the
 * pill above, and every figure keeps its mark: DEMO on made-up sales (with ESTIMATE where it applies), a small "est."
 * on real sold prices, none on the person's own resale value (the label says whose number it is).
 *
 * A result with no resale value yet (no sold prices could be had, and the person has not entered theirs) shows the two
 * steps that need none, the price and the work, and says in words that the rest waits for that number: no figure, no
 * colour.
 */
/**
 * What the most to offer is for, in the line's words (and the deal card's tiles'): "For a $60,000 profit", "For your
 * $80,000 profit target", with "(a share of the resale, est.)" where a target set as a share of the resale (My numbers)
 * is more than the dollars and so rests on the resale estimate too.
 */
export function forTargetWords(deal: Report["deal"], targetIsYours: boolean, est: boolean): string {
  const target = deal.targetProfit;
  const shareSets = est && typeof target === "number" && typeof deal.terms?.targetProfit === "number" && target > deal.terms.targetProfit + 0.5;
  return typeof target === "number" ? `For ${targetIsYours ? "your" : "a"} ${money(target)} profit${targetIsYours ? " target" : ""}${shareSets ? " (a share of the resale, est.)" : ""}` : "For the profit target";
}

export function DealLine({
  deal,
  arv,
  analysed,
  studio,
  demo,
  untested,
  targetSet,
  priceKind,
  go,
  viewKey: controlledViewKey,
  onViewKey,
}: {
  deal: Report["deal"];
  /** The resale value the deal rests on, as the comparable sales give it: its confidence and its range are said on the line. */
  arv?: Report["arv"];
  analysed: Report["deal"];
  studio: Studio;
  demo: boolean;
  untested: boolean;
  /** The person typed the target (Quick numbers): it is called theirs. */
  targetSet: boolean;
  /** What the analysed price is: the listing's asking price, or one the person typed. */
  priceKind: "asking" | "entered";
  go: (to: LineJump) => void;
  /** The view, when the card above holds it (its tiles follow the same view: Deal Studio part 2, 2026-12-01). */
  viewKey?: LineViewKey;
  onViewKey?: (key: LineViewKey) => void;
}) {
  // Which view of the deal the line shows: as planned, the downside, or one month longer (lib/engine/line-views.ts).
  const [ownViewKey, setOwnViewKey] = useState<LineViewKey>("base");
  const viewKey = controlledViewKey ?? ownViewKey;
  const setViewKey = (k: LineViewKey) => (onViewKey ? onViewKey(k) : setOwnViewKey(k));
  // The reasons a chip cannot be chosen, said to a screen reader as well as on hover.
  const whyId = useId();
  if (needsResale(deal)) return <PendingLine deal={deal} priceKind={priceKind} go={go} />;
  const own = deal.resaleBasis === "own";
  const editable = studio.editable && !!studio.inputs;
  const sameAsAnalysed = Math.abs(deal.purchasePrice - analysed.purchasePrice) < 0.5;
  // The target is the person's when they typed it: in Quick numbers, or in the Studio's target field.
  const targetChanged = !!(studio.analysed && studio.inputs && Math.abs(studio.inputs.targetProfit - studio.analysed.targetProfit) > 0.005);
  const targetIsYours = targetSet || targetChanged;
  const target = deal.targetProfit;
  // Where the deal stands, its colour, and how the price stands against the offer: one comparison (lib/engine/deal-line.ts).
  const standing = dealStanding(deal);
  const tone = toneOf(standing);
  const t = TONE[tone];
  const gap = offerGap(deal.purchasePrice, deal.maxAllowableOffer, meetsTarget(deal));
  // The offer as shown and typed: whole dollars, rounded down, so the price typed from it makes the target.
  const offer = wholeOffer(deal.maxAllowableOffer);
  const called = priceWords({ price: deal.purchasePrice, analysedPrice: analysed.purchasePrice, priceKind });
  const Called = called[0].toUpperCase() + called.slice(1);
  const months = studio.inputs?.months ?? deal.terms?.holdingMonths;
  // The view the line shows: each figure the engine's own (lib/engine/line-views.ts); "one month longer" needs Deal
  // Studio's numbers, the downside the deal's stress grid. A view that cannot be had falls back to the plan.
  const views: Record<LineViewKey, LineView | null> = {
    base: lineView("base", deal, months, studio.live),
    downside: lineView("downside", deal, months, studio.live),
    month: lineView("month", deal, months, studio.live),
  };
  const view: LineView = (viewKey !== "base" ? views[viewKey] : null) ?? views.base!;
  const viewed = view.key !== "base";
  // The profit's colour in the view shown (the plan's is the line's own, data-line-tone).
  const viewTone = toneOf(view.standing);
  const vt = TONE[viewTone];
  const viewTag = viewed ? (
    <span className="rounded bg-ink-950 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white" data-line-view-tag>
      {view.key === "downside" ? "Downside" : "+1 month"}
    </span>
  ) : null;
  /** The arrow keys in the chips: choose the next chip that can be chosen (round the ends), and move the focus to it. */
  const moveChip = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = VIEW_KEYS.filter((k) => views[k]);
    const at = keys.indexOf(view.key);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1 + keys.length, ArrowUp: at - 1 + keys.length, Home: 0, End: keys.length - 1 }[e.key];
    if (to === undefined || !keys.length) return;
    e.preventDefault();
    const next = keys[to % keys.length];
    setViewKey(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-line-view-chip="${next}"]`)?.focus();
  };
  const margin = view.resale > 0 ? `${((view.profit / view.resale) * 100).toFixed(1)}%` : "—";
  const resale = resaleWords(deal);
  // The resale rests on placeholder shares of what each part adds (a scope's estimate, or a plan that leaves part of
  // the house below par): every figure solved from it says ESTIMATE, the offer included.
  const estimate = !demo && resaleIsEstimate(deal);
  const resaleKind: ResaleKind = own ? "own" : deal.resaleChoice === "mine" ? "mine" : deal.resaleChoice === "kept" ? "kept" : resaleIsEstimate(deal) ? "estimate" : "found";
  // The figures that rest on the resale (the offer is solved from it, the profit is what it leaves).
  // On real sold prices one small "est." says the figure is an estimate built on them (components/ui/demo.tsx
  // EstMark); how solid it is for this house is the confidence mark's to say. A resale the person typed in Deal Studio
  // is theirs, not an estimate from sold prices: it and what is solved from it carry no "est." (the label says whose
  // number it is), as on a result with no sold prices. A demo keeps ESTIMATE beside DEMO.
  const est = untested && deal.resaleChoice !== "mine";
  const marks = demo ? (
    <>
      {estimate && <EstimateTag />}
      <DemoTag />
    </>
  ) : est ? (
    <EstMark />
  ) : null;
  const offerMarks = demo ? marks : est ? <EstMark onDark /> : null;
  // The renovation is priced from the house and the price list (lib/engine/prices.ts), not from sold prices: it is made
  // up with a demo's made-up house, and never "est." (that mark is about the value drawn from sold prices).
  const workMarks = demo ? <DemoTag /> : null;
  // How solid the resale is, from its own comparable sales (real sold prices and the demo alike; none on the person's
  // own resale value). Said on the line while the resale is the analysis' own or a scope's estimate of it.
  const said = arv && !own && deal.resaleChoice !== "mine" && deal.resaleChoice !== "kept" ? confidenceSaid(arv) : null;
  // A target set as a share of the resale (My numbers), where that share is more than the dollars: it rests on the
  // resale estimate too, and says so.
  const forTarget = forTargetWords(deal, targetIsYours, est);
  const sentences = dealSentences({
    price: deal.purchasePrice,
    analysedPrice: analysed.purchasePrice,
    priceKind,
    maxOffer: deal.maxAllowableOffer,
    target,
    targetIsYours,
    rehabWithReserve: deal.rehabWithReserve,
    resale: deal.arv,
    resaleKind,
    months,
    profit: deal.profit,
    downside: deal.worstCaseProfit,
    demo,
    untested,
    verdict: deal.verdict,
    withheld: deal.withheld,
    confidence: said ? { label: said.label, reason: said.reason } : null,
    careful: deal.careful ? { middle: deal.careful.middle } : null,
  });
  // How far the profit is toward the target, for the bar under it (a picture of the words beside it, nothing more).
  const toward = typeof target === "number" && target > 0 ? Math.min(1, Math.max(0, view.profit / target)) : view.standing === "makes" ? 1 : 0;

  return (
    <div className="@container mt-6" data-deal-line data-line-tone={tone} data-line-standing={standing} data-line-view={view.key}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
        <div role="radiogroup" aria-label="See the deal" className="inline-flex rounded-full border border-[#dce4de] bg-white p-0.5" data-line-views onKeyDown={moveChip}>
          {VIEW_KEYS.map((k) => {
            const v = views[k];
            const on = view.key === k;
            const why = v ? null : chipWhy(k);
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={on}
                // One stop for the Tab key: the chip chosen; the arrow keys move between the others (a radio group).
                tabIndex={on ? 0 : -1}
                disabled={!v}
                aria-describedby={why ? `${whyId}-${k}` : undefined}
                title={v ? viewWords(v) : (why ?? undefined)}
                onClick={() => setViewKey(k)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-200 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40 ${on ? "bg-ink-950 text-white" : "text-ink-700 hover:bg-[#eef2ef] hover:text-ink-950"}`}
                data-line-view-chip={k}
              >
                {k === "base" ? "Base" : k === "downside" ? "Downside" : "+1 month"}
              </button>
            );
          })}
        </div>
        {VIEW_KEYS.filter((k) => !views[k]).map((k) => (
          // A chip that cannot be chosen says why in words on the card (and to a screen reader, aria-describedby).
          <span key={k} id={`${whyId}-${k}`} className="text-xs text-ink-500" data-line-view-why={k}>
            {chipWhy(k)}
          </span>
        ))}
        <span className="text-xs text-ink-700" aria-live="polite" data-line-view-note>
          {viewed
            ? `${viewWords(view)}. Offer up to stays the Base figure${sameAsAnalysed ? "." : `; worked at your price of ${money(deal.purchasePrice)}.`}`
            : "Base, the downside, or one month longer: the same deal, worked by the same numbers."}
        </span>
      </div>
      <ol className="grid grid-cols-1 overflow-hidden rounded-[12px] border border-[#dce4de] bg-[#f4f7f3] @4xl:grid-cols-4" aria-label="The deal, step by step">
        <Step
          step="price"
          first
          tone={tone}
          label={sameAsAnalysed ? (priceKind === "asking" ? "For sale at" : "Your price") : "Your price"}
          value={money(deal.purchasePrice)}
          amount={deal.purchasePrice}
          under={
            <span className={`${small} text-ink-500`} data-line-price-note>
              {sameAsAnalysed ? (priceKind === "asking" ? "What the listing asks" : "The price you entered") : priceKind === "asking" ? `The listing asks ${money(analysed.purchasePrice)}` : `You entered ${money(analysed.purchasePrice)}`}
            </span>
          }
          hint="Change the price"
          onGo={editable ? () => go("price") : undefined}
        />
        <Step
          step="work"
          tone={tone}
          label="Put in"
          tags={
            <>
              {workMarks}
              {view.key === "downside" && viewTag}
            </>
          }
          value={money(view.putIn)}
          amount={view.putIn}
          row={{ "data-card-row": "Renovation + reserve" }}
          under={
            <>
              <span className={`${small} text-ink-500`}>The renovation, with a reserve for what photos cannot show</span>
              {studio.live && (
                <span className={`${small} text-ink-700`} data-line-cash data-line-cash-view={view.cash !== undefined ? view.key : "base"}>
                  {/* The cash of the view showing (RF-04): on the downside the loan does not grow with the work, so what
                      the work runs over is cash; a month longer is a month more out of pocket. Said beside the plan's. */}
                  Cash needed{view.key === "downside" && view.cash !== undefined ? " on the downside" : view.key === "month" && view.cash !== undefined ? " with the month" : ""}:{" "}
                  <span className="tabular font-bold text-ink-950">{money(view.cash ?? studio.live.cashNeeded)}</span>
                  {/* The loan held by its limit against the resale value: the cash rests on the resale estimate. */}
                  {est && studio.live.deal.lines?.loan.binding === "resale" && <EstMark className="ml-1" />}
                  {view.key !== "base" && view.cash !== undefined && Math.abs(view.cash - studio.live.cashNeeded) >= 0.5 && (
                    <span className="block text-ink-500" data-line-cash-plan>
                      {money(studio.live.cashNeeded)} as planned, {money(Math.abs(view.cash - studio.live.cashNeeded))} {view.cash > studio.live.cashNeeded ? "more" : "less"}
                      {/* Why, only where it is so: itemised terms with a loan (it was sized on the work expected). */}
                      {view.key === "downside" && (studio.live.deal.lines?.loan.amount ?? 0) > 0 ? ": the loan does not grow with the work" : ""}
                    </span>
                  )}
                  {view.key !== "base" && view.cash === undefined && <span className="block text-ink-500">As planned: not worked out for this view</span>}
                </span>
              )}
            </>
          }
          hint="See the budget"
          onGo={() => go("plan")}
        />
        <Step
          step="resale"
          tone={tone}
          label={own ? "Sells for" : "Sells for about"}
          tags={
            <>
              {marks}
              {view.key === "downside" && viewTag}
            </>
          }
          value={money(view.resale)}
          amount={view.resale}
          row={{ "data-card-row": "Resale value", "data-resale-basis": deal.resaleBasis ?? "saved" }}
          under={
            <>
              <span className={`${small} text-ink-500`}>{own ? "Your resale value: the one you entered" : resale.label}</span>
              {said && arv && <ConfidenceMark arv={arv} careful={deal.careful} resale={deal.arv} compact />}
            </>
          }
          hint={own ? "Change it" : "See what supports it"}
          onGo={() => go(own ? "resale" : "comps")}
        />
        <Step
          step="profit"
          variant="profit"
          tone={viewTone}
          hatch={demo}
          label="You make about"
          tags={
            <>
              {marks}
              {viewTag}
            </>
          }
          value={money(view.profit)}
          amount={view.profit}
          valueData={{ "data-verdict-profit": "", "data-line-view-profit": view.key }}
          under={
            <>
              <ToneChip tone={viewTone} standing={view.standing} words={toneWords(view.standing, targetIsYours)} />
              <span className={`${small} text-ink-700`}>
                <span className="tabular font-bold text-ink-950" data-profit-margin>
                  {margin}
                </span>{" "}
                margin{typeof view.months === "number" ? ` · ${view.months} month${view.months === 1 ? "" : "s"}` : ""}
              </span>
              {/* ink-700, not the notes' ink-500: on a coloured ground the lighter grey falls under 4.5:1. */}
              {/* The price this profit is at, in figures (2026-12-01): never read as the most to offer's. */}
              <span className={`${small} text-ink-700`} data-line-at>
                If you pay <span className="tabular font-bold text-ink-950">{money(deal.purchasePrice)}</span>
                {sameAsAnalysed ? (priceKind === "asking" ? ", the asking price" : ", the price you entered") : ", your price"} · before tax
              </span>
              {viewTone !== "bad" && (
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-white/80" data-line-meter>
                  <span className={`block h-full rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none ${vt.bar}`} style={{ width: `${Math.round(toward * 100)}%` }} />
                </span>
              )}
            </>
          }
          hint="See the math"
          onGo={() => go("overview")}
        />
      </ol>

      <OfferAnswer
        label={gap.kind === "none" ? "Offer up to" : `${forTarget.replace(/^For /, "To make ")}, offer up to`}
        tags={offerMarks}
        value={gap.kind === "none" ? "None" : money(offer)}
        row={{ "data-card-row": "Most you could offer" }}
        under={
          <>
            {gap.kind === "none" ? (
              <span className={`${small} text-[#c3ccd0]`}>{`No price works ${forTarget[0].toLowerCase()}${forTarget.slice(1)}`}</span>
            ) : (
              <span className={`${small} font-semibold ${t.tint}`} data-line-gap>
                {gap.kind === "at" ? `${Called} is this offer` : gap.kind === "above" ? `${money(gap.by)} under ${called}` : `${Called} is ${money(gap.by)} below it`}
              </span>
            )}
            <span className="block text-[10px] leading-snug text-[#9aa5aa]">An estimate, not advice</span>
          </>
        }
        hint="Try a price"
        onGo={editable ? () => go("price") : undefined}
      />

      {editable && <OfferDrag deal={deal} analysed={analysed} studio={studio} priceKind={priceKind} marks={offerMarks ? (demo ? <DemoTag /> : <EstMark />) : null} />}

      <p className={`mt-4 border-l-4 pl-4 text-[15px] leading-relaxed text-ink-900 ${t.edge}`} data-deal-sentence>
        {sentences.join(" ")}
      </p>
      {editable && (gap.kind === "above" || !sameAsAnalysed) && (
        <div className="mt-3 flex flex-wrap gap-2 print:hidden" data-line-actions>
          {gap.kind === "above" && (
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => studio.set("purchase", offer)} data-line-use-max>
              See the deal at {money(offer)}
            </button>
          )}
          {!sameAsAnalysed && (
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => studio.set("purchase", analysed.purchasePrice)} data-line-back>
              Back to {priceKind === "asking" ? "the asking price" : "the price you entered"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const OFFER_RANGE_CSS =
  ".rf-offer-range::-webkit-slider-runnable-track{background:transparent;height:24px}" +
  ".rf-offer-range::-moz-range-track{background:transparent}" +
  ".rf-offer-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;margin-top:1px;width:22px;height:22px;border-radius:9999px;background:#fff;border:2px solid #101820;box-shadow:0 1px 3px rgba(16,24,32,.25);cursor:grab;transition:transform .15s ease}" +
  ".rf-offer-range::-moz-range-thumb{width:20px;height:20px;border-radius:9999px;background:#fff;border:2px solid #101820;box-shadow:0 1px 3px rgba(16,24,32,.25);cursor:grab}" +
  ".rf-offer-range:active::-webkit-slider-thumb{cursor:grabbing;transform:scale(1.1)}" +
  ".rf-offer-range:focus{outline:none}" +
  ".rf-offer-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 4px rgba(255,106,61,.4)}" +
  ".rf-offer-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 4px rgba(255,106,61,.4)}" +
  "@media (prefers-reduced-motion:reduce){.rf-offer-range::-webkit-slider-thumb{transition:none}.rf-offer-range:active::-webkit-slider-thumb{transform:none}}";

/**
 * Your offer, moved along a track (2026-12-01, the owner's design: "drag the offer"): from about half the analysed price
 * to 10% above it, in $1,000 steps, with the most to offer marked on it. It moves Deal Studio's own price
 * (studio.set("purchase")), so every figure on the line is the engine's at that price, the same as Deal Studio's price
 * field and slider show, and nothing is saved: the deal as analysed stays the saved one unless the person keeps a
 * scenario (Save this scenario). A price outside the track (typed in Deal Studio) is shown as it is, with the handle at
 * the nearest end.
 */
function OfferDrag({ deal, analysed, studio, priceKind, marks }: { deal: Report["deal"]; analysed: Report["deal"]; studio: Studio; priceKind: "asking" | "entered"; marks: ReactNode }) {
  const track = offerTrack(analysed.purchasePrice);
  if (!track) return null;
  const price = deal.purchasePrice;
  const at = snapOffer(price, track);
  const same = Math.abs(price - analysed.purchasePrice) < 0.5;
  const none = deal.maxAllowableOffer < 0;
  const offer = wholeOffer(deal.maxAllowableOffer);
  const offerAt = none ? null : trackAt(offer, track);
  const askingAt = trackAt(analysed.purchasePrice, track);
  const fill = ((at - track.min) / (track.max - track.min)) * 100;
  const asking = priceKind === "asking" ? "the asking price" : "the price you entered";
  const tone = TONE[toneOf(dealStanding(deal))];
  return (
    <div className="mt-4 rounded-[12px] border border-[#dce4de] bg-white px-4 pb-3 pt-4 print:hidden" data-offer-drag>
      {/* The handle's own look (kept here, with the one control that uses it). */}
      <style href="rf-offer-range" precedence="default">{OFFER_RANGE_CSS}</style>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <label htmlFor="offer-drag" className="text-sm font-bold text-ink-900">
          {same ? `Drag your offer: now at ${asking}` : "Your offer"}
        </label>
        <span className="tabular text-lg font-bold tracking-tight text-ink-950" data-offer-drag-value>
          <Count value={price} format={money} />
        </span>
      </div>
      <div className="relative mt-3 h-6">
        {/* The track: filled up to the handle, with the most to offer and the analysed price marked on it. */}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#e6ece8]" />
        <span aria-hidden className={`pointer-events-none absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none ${tone.bar}`} style={{ width: `${fill}%` }} />
        {offerAt !== null && <span aria-hidden className="pointer-events-none absolute top-0 h-6 w-0.5 -translate-x-1/2 rounded bg-good" style={{ left: `${offerAt * 100}%` }} data-offer-drag-max-mark title={`The most to offer: ${money(offer)}`} />}
        {askingAt !== null && <span aria-hidden className="pointer-events-none absolute top-0 h-6 w-0.5 -translate-x-1/2 rounded bg-ink-300" style={{ left: `${askingAt * 100}%` }} data-offer-drag-asking-mark />}
        <input
          id="offer-drag"
          type="range"
          min={track.min}
          max={track.max}
          step={track.step}
          value={at}
          aria-valuetext={`${money(price)}${same ? `, ${asking}` : ""}${none ? "" : `. The most to offer is ${money(offer)}`}`}
          onChange={(e) => studio.set("purchase", snapOffer(Number(e.target.value), track))}
          className="rf-offer-range absolute inset-0 h-6 w-full cursor-pointer appearance-none bg-transparent"
          data-offer-drag-range
        />
      </div>
      <div className="mt-1 flex justify-between gap-3 text-[11px] text-ink-500">
        <span>{money(track.min)}</span>
        {/* The most to offer beyond either end of the track: said at that end, so it is never lost. */}
        {!none && offerAt === null && (
          <span className="text-center font-semibold text-good" data-offer-drag-max-beyond>
            {offer > track.max ? `The most to offer, ${money(offer)}, is above this range →` : `← The most to offer, ${money(offer)}, is below this range`}
          </span>
        )}
        <span>{money(track.max)}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" disabled={none} onClick={() => studio.set("purchase", offer)} data-drag-use-max>
          {none ? "No offer makes the target" : `Use maximum offer: ${money(offer)}`}
        </button>
        {marks}
        <span className="text-[11px] leading-snug text-ink-500">
          <span className="mr-1 inline-block h-2.5 w-0.5 rounded bg-good align-middle" aria-hidden />
          the most to offer · <span className="mr-1 inline-block h-2.5 w-0.5 rounded bg-ink-300 align-middle" aria-hidden />
          {asking}. Only your offer moves: the resale, the work and your numbers stay. Nothing is saved until you save a scenario.
        </span>
      </div>
    </div>
  );
}

/**
 * The line of a result that has no resale value yet: what the listing asks and what the work costs, as figures, and
 * the three steps that rest on a resale as one plain cell that says what they wait for. No number, no colour.
 */
function PendingLine({ deal, priceKind, go }: { deal: Report["deal"]; priceKind: "asking" | "entered"; go: (to: LineJump) => void }) {
  const sentences = pendingSentences({ price: deal.purchasePrice, priceKind, rehabWithReserve: deal.rehabWithReserve });
  return (
    <div className="@container mt-6" data-deal-line data-line-pending>
      <ol className="grid grid-cols-1 overflow-hidden rounded-[12px] border border-[#dce4de] bg-[#f4f7f3] @4xl:grid-cols-5" aria-label="The deal, step by step">
        <Step step="price" first tone="thin" label={priceKind === "asking" ? "For sale at" : "Your price"} value={money(deal.purchasePrice)} under={<span className={`${small} text-ink-500`}>{priceKind === "asking" ? "What the listing asks" : "The price you entered"}</span>} />
        <Step
          step="work"
          tone="thin"
          label="Put in"
          value={money(deal.rehabWithReserve)}
          row={{ "data-card-row": "Renovation + reserve" }}
          under={<span className={`${small} text-ink-500`}>The renovation, with a reserve for what photos cannot show</span>}
          hint="See the budget"
          onGo={() => go("plan")}
        />
        <li className="relative min-w-0 border-t border-[#dce4de] @4xl:col-span-3 @4xl:border-l @4xl:border-t-0" data-deal-step="needs-resale">
          <button type="button" onClick={() => go("resale")} className="group flex h-full w-full flex-col items-start justify-center gap-1.5 bg-white p-4 text-left @5xl:p-5">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-700">Offer up to · Sells for · You make</span>
            <span className="text-[17px] font-bold leading-snug tracking-tight text-ink-950" data-line-needs>Need your resale value</span>
            <span className={`${small} text-ink-700`}>RenoFlip found no sold prices for this house. Enter what you expect it to sell for after the work, and the offer and the profit are worked out from it.</span>
            <span className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-ink-700 underline-offset-2 group-hover:underline print:hidden">
              Enter the resale value
              <Icon name="chevron-right" className="h-3 w-3" strokeWidth={2.2} />
            </span>
          </button>
        </li>
      </ol>
      <p className="mt-4 border-l-4 border-ink-300 pl-4 text-[15px] leading-relaxed text-ink-900" data-deal-sentence>
        {sentences.join(" ")}
      </p>
      {/* No resale value, no offer to move: said once, plainly. */}
      <p className="mt-2 text-xs text-ink-500 print:hidden" data-offer-drag-off>
        Dragging your offer opens once the resale value is in: an offer is worked from what the house sells for.
      </p>
    </div>
  );
}
