"use client";

import type { ReactNode } from "react";
import type { Report } from "@/lib/engine/types";
import { dealSentences, dealStanding, meetsTarget, offerGap, pendingSentences, priceWords, toneOf, toneWords, wholeOffer, type DealTone, type ResaleKind } from "@/lib/engine/deal-line";
import { needsResale } from "@/lib/engine/own-resale";
import { confidenceSaid } from "@/lib/engine/confidence";
import { ConfidenceMark } from "./confidence";
import { DemoTag, EstMark, EstimateTag } from "@/components/ui/demo";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { TONE, ToneChip } from "@/components/ui/tone";
import { resaleIsEstimate, resaleWords } from "./resale";
import type { Studio } from "./studio";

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
        {/* Keyed on what it says: a changed number is a new element, and settles in (never counts through others). */}
        <span key={value} className="rf-tick">
          {value}
        </span>
      </strong>
    </>
  );
  const shape = `group relative flex h-full w-full items-center justify-between gap-3 p-4 text-left @4xl:flex-col @4xl:items-stretch @4xl:justify-start @4xl:gap-1.5 @5xl:p-5 ${ground}`;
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
 * The deal in one line (2026-11-29): for sale at → offer up to → put in → sells for about → you make about, then the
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
}) {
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
  const margin = deal.arv > 0 ? `${((deal.profit / deal.arv) * 100).toFixed(1)}%` : "—";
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
  const shareSets = est && typeof target === "number" && typeof deal.terms?.targetProfit === "number" && target > deal.terms.targetProfit + 0.5;
  const forTarget = typeof target === "number" ? `For ${targetIsYours ? "your" : "a"} ${money(target)} profit${targetIsYours ? " target" : ""}${shareSets ? " (a share of the resale, est.)" : ""}` : "For the profit target";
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
  const toward = typeof target === "number" && target > 0 ? Math.min(1, Math.max(0, deal.profit / target)) : meetsTarget(deal) ? 1 : 0;

  return (
    <div className="@container mt-6" data-deal-line data-line-tone={tone} data-line-standing={standing}>
      <ol className="grid grid-cols-1 overflow-hidden rounded-[12px] border border-[#dce4de] bg-[#f4f7f3] @4xl:grid-cols-5" aria-label="The deal, step by step">
        <Step
          step="price"
          first
          tone={tone}
          label={sameAsAnalysed ? (priceKind === "asking" ? "For sale at" : "Your price") : "Your price"}
          value={money(deal.purchasePrice)}
          under={
            <span className={`${small} text-ink-500`} data-line-price-note>
              {sameAsAnalysed ? (priceKind === "asking" ? "What the listing asks" : "The price you entered") : priceKind === "asking" ? `The listing asks ${money(analysed.purchasePrice)}` : `You entered ${money(analysed.purchasePrice)}`}
            </span>
          }
          hint="Change the price"
          onGo={editable ? () => go("price") : undefined}
        />
        <Step
          step="offer"
          variant="offer"
          tone={tone}
          label="Offer up to"
          tags={offerMarks}
          value={gap.kind === "none" ? "None" : money(offer)}
          row={{ "data-card-row": "Most you could offer" }}
          under={
            <>
              <span className={`${small} text-[#c3ccd0]`}>{gap.kind === "none" ? `No price works ${forTarget[0].toLowerCase()}${forTarget.slice(1)}` : forTarget}</span>
              {gap.kind !== "none" && (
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
        <Step
          step="work"
          tone={tone}
          label="Put in"
          tags={workMarks}
          value={money(deal.rehabWithReserve)}
          row={{ "data-card-row": "Renovation + reserve" }}
          under={
            <>
              <span className={`${small} text-ink-500`}>The renovation, with a reserve for what photos cannot show</span>
              {studio.live && (
                <span className={`${small} text-ink-700`} data-line-cash>
                  Cash needed: <span className="tabular font-bold text-ink-950">{money(studio.live.cashNeeded)}</span>
                  {/* The loan held by its limit against the resale value: the cash rests on the resale estimate. */}
                  {est && studio.live.deal.lines?.loan.binding === "resale" && <EstMark className="ml-1" />}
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
          tags={marks}
          value={money(deal.arv)}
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
          tone={tone}
          hatch={demo}
          label="You make about"
          tags={marks}
          value={money(deal.profit)}
          valueData={{ "data-verdict-profit": "" }}
          under={
            <>
              <ToneChip tone={tone} standing={standing} words={toneWords(standing, targetIsYours)} />
              <span className={`${small} text-ink-700`}>
                <span className="tabular font-bold text-ink-950" data-profit-margin>
                  {margin}
                </span>{" "}
                margin{typeof months === "number" ? ` · ${months} month${months === 1 ? "" : "s"}` : ""}
              </span>
              {/* ink-700, not the notes' ink-500: on a coloured ground the lighter grey falls under 4.5:1. */}
              <span className={`${small} text-ink-700`} data-line-at>
                {sameAsAnalysed ? (priceKind === "asking" ? "At the asking price" : "At the price you entered") : `At your price of ${money(deal.purchasePrice)}`}, before tax
              </span>
              {tone !== "bad" && (
                <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-white/80" data-line-meter>
                  <span className={`block h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${t.bar}`} style={{ width: `${Math.round(toward * 100)}%` }} />
                </span>
              )}
            </>
          }
          hint="See the math"
          onGo={() => go("overview")}
        />
      </ol>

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
    </div>
  );
}
