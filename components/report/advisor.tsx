"use client";

import { useMemo, useState } from "react";
import type { CompResult, Report } from "@/lib/engine/types";
import { paysNote, type CategoryKey, type PlanItem, type ScopeOption } from "@/lib/engine/renovation";
import { ADVISOR_BOUNDS, APPROACHES, COUNT_UNITS, WHOLE_COUNT_UNITS, afterCrew, approaches, countWords, coveredBy, takesPlaceOf, type CountUnit, type CostLine, bestAgainstNow, belowTypical, choiceKeys, compsAtOrAbove, compsByCondition, compsCondition, highestProfit, resaleIsEstimate, scopeWords, type BestScope } from "@/lib/engine/advisor";
import { UNIT_WORDS, type HouseAddOn } from "@/lib/engine/prices";
import { ADDONS_COMMON_NOTE, ADDONS_COMMON_TITLE, ADDONS_NOTE, ADDONS_OTHER_TITLE, ADDONS_TITLE, CREW_HINT, OUTSIDE_RESERVE, costsNote } from "@/lib/pricing/words";
import { DemoTag, EstMark, EstimateTag } from "@/components/ui/demo";
import { money } from "@/components/ui/format";
import { Icon, type IconName } from "@/components/ui/icon";
import { StandingChip, TONE } from "@/components/ui/tone";
import { dealStanding as standingOf, toneOf, wholeOffer, withWeakComps, type ToneInput } from "@/lib/engine/deal-line";
import { gateReasons, gatedVerdict, photoReasons } from "@/lib/engine/gate";
import { REPAIR_NAME } from "@/lib/finder/no-photos";
import { keptNoPhotos } from "@/lib/engine/no-photos-mark";
import { NumberField, type Studio } from "./studio";
import { Block } from "./report-view";
import { ScopeLadder } from "./plan-view";
import { belowTypicalWords } from "./resale";

const pct = (n: number | null) => (n === null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(1)}%`);

/**
 * How the comparable sales were adjusted, in words that hold for these sales: to this house fully renovated only where
 * the records say the condition each sold in (the demo's do; real records as a rule do not: comps.ts compareToComp).
 */
function adjustedWords(comps: CompResult[]): string {
  const c = compsCondition(comps);
  if (c.adjusted === "all") return "adjusted to this house fully renovated";
  if (c.adjusted === "none") return "adjusted for size and features, not for condition (the records don't say it)";
  return `adjusted for size and features, and for condition only where the record says it (${c.withCondition} of ${c.total})`;
}

/**
 * The marks a figure carries. On made-up sales (a deployment with no data provider): DEMO, with ESTIMATE where it rests
 * on placeholder rates, as before. On real sold prices: one small "est." (components/ui/demo.tsx EstMark), which says
 * both. On the person's own resale value (no sold prices): none, the figure is worked from their number and says so
 * in words where it stands.
 */
export function Marks({ demo, untested, estimate, onDark }: { demo: boolean; untested: boolean; estimate?: boolean; onDark?: boolean }) {
  if (demo)
    return (
      <>
        {estimate && <EstimateTag className="ml-1.5" />}
        <DemoTag className="ml-1.5" />
      </>
    );
  return untested ? <EstMark className="ml-1.5" onDark={onDark} /> : null;
}

export const OPTION_WORD: Record<ScopeOption, string> = { skip: "Leave", refresh: "Refresh", replace: "Replace" };

/**
 * Deal Studio's renovation advisor (the design's "Choose your approach" and "Make the plan yours"): three approaches
 * with what each costs, may sell for and leaves at the person's price; the scope with the highest profit; every line of
 * the plan to leave, refresh or replace, with its cost to change and "my crew is X% cheaper". All worked in the browser.
 */
export function AdvisorPanel({ studio, report, demo, untested }: { studio: Studio; report: Report; demo: boolean; untested: boolean }) {
  const a = studio.advisor;
  const x = studio.inputs;
  const asking = report.deal.purchasePrice;
  const cards = useMemo(() => (a && x ? approaches(a.base, x, a.state.crewPct, asking, a.state.addons, a.state.counts) : []), [a, x, asking]);
  const [best, setBest] = useState<{ key: string; best: BestScope } | null>(null);
  const [typing, setTyping] = useState(false);
  if (!a || !x || !studio.live) return null;
  const live = studio.live;
  const range = report.arv;
  const bestKey = JSON.stringify([x, a.state.costs, a.state.crewPct, a.state.addons]);
  // Priced from the price list (2026-11-30): the crew discount comes off the labor share, and each line says how it was sized.
  const stamp = a.base.basis.priceList ?? null;
  const listed = !!a.base.basis.prices;
  const addons = a.base.basis.addons ?? [];
  const shownBest = best && best.key === bestKey ? best.best : null;
  // Like with like: the scope now on its own estimated resale, as the best scope is.
  const vs = shownBest ? bestAgainstNow(a.base, x, a.state, shownBest, asking) : null;
  const keys = choiceKeys(a.base.basis);
  const resaleNow = studio.resale;
  const estimateNow = a.now.estimate;
  const atYourPrice = Math.abs(x.purchase - asking) < 0.5 ? `at the asking price of ${money(asking)}` : `at your price of ${money(x.purchase)}`;
  // No sold prices: every approach is worked on the person's own resale value, and none says what a part adds.
  const own = !!a.base.own;
  // Weak comparable sales (real sold prices), or ones not confirmed when the deal was saved (lib/engine/gate.ts
  // gateReasons): an approach whose numbers work is amber, "Check the comps", never green. No photos read
  // (Report.noPhotos): amber too, "check first", on a demo as well.
  const held = demo || own ? photoReasons(report) : gateReasons(report);
  const noPhotos = held.some((r) => r.code === "NO_PHOTOS");
  // The repair the plan is, where no photos were read (the mark as it may be kept: lib/engine/no-photos-mark.ts).
  const choice = keptNoPhotos(report.noPhotos, report.subject?.condition)?.repair;
  const dealStanding = (d: ToneInput) =>
    standingOf(noPhotos && (d.verdict === "GO" || d.verdict === undefined) ? { ...d, verdict: gatedVerdict(held), withheld: held } : withWeakComps(d, held.length > 0));

  return (
    <section className="space-y-6" data-advisor>
      {/* The design's "Compare renovation plans" (2026-12-01, Deal Studio part 2): three cards, the one in use peach
          with "✓ Selected", each with its renovation, its months and its potential profit with a bar; "Compare best
          profit" beside the heading. What each resale rests on is said on it (est.) and in the fold under the cards. */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="kicker text-[#b9411d]">Choose your approach</p>
          <h3 className="mt-3 text-[26px] font-bold leading-tight tracking-[-0.04em] text-ink-950">Compare renovation plans</h3>
          <p className="mt-1 text-sm text-ink-500" data-approaches-intro>
            {own ? `What each approach costs and leaves you ${atYourPrice}. Every approach is worked on your resale value, ${money(resaleNow)}: RenoFlip found no sold prices for this house, so it cannot say what a lighter or a bigger job would sell for.` : `What each approach costs, may sell for and leaves you ${atYourPrice}.${demo ? " On demo numbers." : ""}`}
          </p>
        </div>
        {!own && (
          <button type="button" className="btn-secondary inline-flex items-center gap-2 text-sm" onClick={() => setBest({ key: bestKey, best: highestProfit(a.base, x, a.state, asking) })} data-find-best>
            <Icon name="sparkle" className="h-4 w-4 text-[#b9411d]" />
            Compare best profit
          </button>
        )}
      </div>

      {/* On a phone the three cards sit in a row to swipe through (the row scrolls, never the page). */}
      <div className="relative -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 [contain:inline-size] lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0 lg:pb-0 lg:[contain:none]" data-approaches>
        {cards.map((c) => {
          const selected = a.approach === c.id;
          // In use only when the scope AND the resale are the card's: the same scope on another resale can still be
          // clicked, to take the card's resale back.
          const inUse = selected && Math.abs(resaleNow - c.resale) < 0.5;
          const noPrice = c.live.deal.maxAllowableOffer < 0;
          const standing = dealStanding(c.live.deal);
          const tone = TONE[toneOf(standing)];
          // The bar: the card's profit against the best of the three (a loss draws none).
          const top = Math.max(...cards.map((k) => k.live.deal.profit), 0);
          const share = top > 0 ? Math.max(0, Math.min(1, c.live.deal.profit / top)) : 0;
          return (
            <div key={c.id} className={`flex w-[84%] min-w-0 shrink-0 snap-start flex-col rounded-[14px] border p-5 sm:w-[60%] lg:w-auto ${selected ? "border-[#d9673f] bg-[#fff5ee]" : "border-ink-200 bg-white"}`} data-approach={c.id} data-approach-selected={selected ? "true" : undefined} data-approach-estimated={c.estimated ? "true" : "false"}>
              <div className="flex min-h-[22px] flex-wrap items-center gap-2">
                {selected && (
                  <span className="inline-flex items-center gap-1 rounded-[5px] bg-[#b9411d] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white" data-approach-badge>
                    <Icon name="check" className="h-3 w-3" strokeWidth={3} />
                    Selected
                  </span>
                )}
                {c.id === "ready" && <span className="rounded-[5px] bg-[#f3ede6] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#8a5a3c]">The analysis</span>}
              </div>
              <p className="mt-3 text-xl font-bold tracking-tight text-ink-950">{c.label}</p>
              <p className="mt-1 text-xs leading-snug text-ink-500">{choice && c.id === "ready" ? `The analysis' plan: your ${REPAIR_NAME[choice]} repair choice from the deal finder, priced from the list.` : own && c.id === "ready" ? "The analysis' plan: what the photos show each part needs." : c.blurb}</p>
              <div className="mt-4 flex items-end justify-between gap-3">
                <div>
                  <p className="tabular text-lg font-bold tracking-tight text-ink-950" data-approach-rehab>{money(c.rehab)}</p>
                  <p className="flex items-center text-xs text-ink-500">
                    Renovation
                    {demo && <DemoTag className="ml-1.5" />}
                  </p>
                </div>
                <div className="text-right">
                  <p className="tabular text-lg font-bold tracking-tight text-ink-950" data-approach-months>{c.months}</p>
                  <p className="text-xs text-ink-500">month{c.months === 1 ? "" : "s"}</p>
                </div>
              </div>
              <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-700" data-approach-facts>
                <div className="flex items-center gap-1">
                  <dt className="flex items-center">
                    {own ? "Your resale value" : "Resale"}
                    <Marks demo={demo} untested={untested} estimate={c.estimated && !demo} />
                  </dt>
                  <dd className="tabular font-semibold text-ink-950" data-approach-resale>{money(c.resale)}</dd>
                </div>
                <div className="flex items-center gap-1">
                  <dt className="flex items-center">
                    Margin
                    <Marks demo={demo} untested={untested} />
                  </dt>
                  <dd className="tabular font-semibold text-ink-950">{pct(c.live.margin)}</dd>
                </div>
                <div className="flex items-center gap-1">
                  <dt className="flex items-center">
                    Offer up to
                    <Marks demo={demo} untested={untested} />
                  </dt>
                  <dd className="tabular font-semibold text-ink-950">{noPrice ? "None" : money(wholeOffer(c.live.deal.maxAllowableOffer))}</dd>
                </div>
              </dl>
              <div className="mt-4 border-t border-ink-200 pt-3">
                <div className="flex flex-wrap items-end justify-between gap-x-3">
                  <p className="flex items-center text-xs font-semibold text-ink-700">
                    Potential profit
                    <Marks demo={demo} untested={untested} />
                  </p>
                  <p className={`tabular text-[28px] font-bold leading-none tracking-[-0.04em] ${tone.text}`} data-approach-profit data-tone={toneOf(standing)}>
                    {money(c.live.deal.profit)}
                  </p>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden data-approach-bar>
                  <div className={`h-full rounded-full ${selected ? "bg-[#d9673f]" : tone.bar}`} style={{ width: `${Math.round(share * 100)}%` }} />
                </div>
                <StandingChip standing={standing} className="mt-2" />
                {c.belowTypical.length > 0 && (
                  <p className="mt-1 text-xs font-semibold text-thin" data-approach-below-typical>
                    Your crew&apos;s discount takes {c.belowTypical.map((l) => l.label).join(", ")} below the typical range for the work.
                  </p>
                )}
              </div>
              <button type="button" aria-pressed={inUse} disabled={inUse} onClick={() => a.applyApproach(c.id)} className={`${inUse ? "btn-secondary opacity-80" : "btn-secondary"} mt-4 text-sm`} data-use-approach={c.id}>
                {inUse ? "In use" : selected ? `Use ${c.label}'s resale` : `Use ${c.label}`}
              </button>
            </div>
          );
        })}
      </div>
      <details className="-mt-2 text-xs text-ink-500" data-approaches-more>
        <summary className="cursor-pointer font-semibold text-ink-700">How the cards are worked out</summary>
        <p className="mt-2 max-w-3xl leading-relaxed" data-approaches-how>
          {own
            ? "If a lighter or a bigger job would sell for another price, change your resale value: nothing here moves it."
            : demo
              ? "On demo numbers."
              : `${
                  a.base.analysisEstimated
                    ? "Every approach's resale here is an estimate, Market-ready's too: the analysis' plan leaves part of the house below par, and what each part adds comes from placeholder rates, not from these sales."
                    : "Cosmetic and Premium's resale is an estimate: what each part adds comes from placeholder rates, not from these sales. Market-ready's is the analysis' own, the fully renovated value."
                } Similar homes, ${adjustedWords(report.arv.comps)}, sold for ${money(range.low)} to ${money(range.high)} (the middle of the sales). Each approach keeps your timeline and assumptions; its months follow its kind of work where you have not set them.`}
        </p>
      </details>
      <p className="-mt-3 text-xs text-ink-500" data-approaches-note>
        The cards use the standard costs{a.state.crewPct > 0 ? `, less your crew's ${Math.round(a.state.crewPct * 1000) / 10}%${listed ? " on labor" : ""}` : a.state.crewPct < 0 ? `, plus ${Math.round(-a.state.crewPct * 1000) / 10}% for your crew${listed ? " on labor" : ""}` : ""}{a.now.cost.addons.length > 0 ? `, with the ${a.now.cost.addons.length === 1 ? "job" : `${a.now.cost.addons.length} jobs`} you added` : ""}; a cost you type for a line counts in the plan below, not on the cards.
      </p>

      {/* "Compare best profit": what it is, said in one line, and what it found. With no sold prices every scope sells
          for the one number the person entered, so the scope with the highest profit would simply be the cheapest: it
          is not offered. */}
      {!own && <div className="rounded-[12px] border border-ink-200 bg-white px-4 py-3" data-best>
        <p className="text-xs leading-relaxed text-ink-500" data-best-note>
          <span className="font-semibold text-ink-900">Compare best profit: the highest profit, by the rough value estimate.</span> It tries every way to leave, refresh or replace the parts that need work and keeps the one with the most profit {atYourPrice}, on each scope&apos;s estimated resale{studio.monthsFollow ? " and at the months its kind of work takes" : ""}. It does not look at cash. The plan follows the photos; Compare best profit follows the numbers, which rest on RenoFlip&apos;s rough estimate of what each part adds, so the two can differ.
        </p>
        {shownBest && vs && (
          <div className="mt-3 flex flex-wrap items-start gap-4 border-t border-ink-200 pt-3">
            <div className="min-w-0 flex-1 space-y-1 text-sm text-ink-700" role="status" aria-live="polite" data-best-result>
              <p>
                <span className="font-bold text-ink-950">{scopeWords(a.base, shownBest.choices) || "Nothing beyond what is required"}</span>
              </p>
              <p>
                Profit <span className="tabular font-bold text-ink-950" data-best-profit>{money(shownBest.live.deal.profit)}</span>
                <Marks demo={demo} untested={untested} estimate={!demo} /> (<span data-best-gain>{vs.profit >= 0 ? "+" : "−"}
                {money(Math.abs(vs.profit))} on your scope now, both on each scope&apos;s estimated resale</span>) · renovation {money(shownBest.rehab)} · resale {money(shownBest.resale)} · cash needed {money(shownBest.live.cashNeeded)} (
                {vs.cash >= 0 ? "+" : "−"}
                {money(Math.abs(vs.cash))}) · margin {pct(shownBest.live.margin)} · worked at <span data-best-months>{shownBest.months} month{shownBest.months === 1 ? "" : "s"}</span>.
              </p>
              {!vs.nowOnEstimate && (
                <p className="text-xs text-ink-700" data-best-other-resale>
                  Your deal now uses {money(resaleNow)} ({a.state.resale.basis === "mine" ? "your resale" : "the resale kept"}), not your scope&apos;s estimate of {money(estimateNow)}: its profit on the card above is on that resale.
                </p>
              )}
              {shownBest.belowTypical.length > 0 && (
                <p className="text-xs font-semibold text-thin" data-best-below-typical>
                  It rests on costs below the typical range for the work: {belowTypicalWords(shownBest.belowTypical)}.
                </p>
              )}
              <p className="text-xs text-ink-500">
                {shownBest.compared.toLocaleString("en-US")} scopes compared.{" "}
                {studio.monthsFollow ? "Each scope is worked at the months its kind of work takes; set the timeline yourself to work them all at yours." : `Every scope is worked at your ${x.months} month${x.months === 1 ? "" : "s"}: a bigger job usually takes longer, so set the timeline if it does.`}
              </p>
            </div>
            <button type="button" className="btn-accent text-sm" onClick={() => a.applyScope(shownBest.choices)} data-use-best>
              Use this scope
            </button>
          </div>
        )}
      </div>}

      {a.state.reviewOpen && !own && (
        <div className="rounded-[14px] border border-[#f0dcb4] bg-[#fff8ea] p-5 text-sm text-ink-900" role="status" data-review-resale>
          <p className="font-bold">Scope changed: review the resale.</p>
          {a.state.resale.basis === "estimate" ? (
            <p className="mt-1 text-ink-700">
              The resale is now the estimate for this scope, <span className="tabular font-bold text-ink-950">{money(resaleNow)}</span>
              <Marks demo={demo} untested={untested} estimate={!demo} />. It rests on placeholder rates for what each part adds
              {demo ? "." : `, so check it against the sold homes: similar homes, ${adjustedWords(report.arv.comps)}, sold for ${money(range.low)} to ${money(range.high)}.`}
            </p>
          ) : (
            <p className="mt-1 text-ink-700">
              {a.state.resale.basis === "mine" ? "Your resale is " : "The scope changed and the resale stays "}
              <span className="tabular font-bold text-ink-950">{money(resaleNow)}</span>. The estimate for this scope is{" "}
              <span className="tabular font-bold text-ink-950" data-review-estimate>{money(estimateNow)}</span>
              <Marks demo={demo} untested={untested} estimate={!demo} />.
            </p>
          )}
          {a.state.resale.basis === "mine" && resaleNow > a.base.fullValue + 0.5 && (
            <p className="mt-2 font-semibold text-thin" data-review-above-full>
              Your resale is above this house&apos;s fully renovated value from the comparable sales, {money(a.base.fullValue)}. No GO rests on it: while it is in use, the verdict is CHECK FIRST at best.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-2">
            {a.state.resale.basis === "estimate" ? (
              <button type="button" className="btn-secondary text-sm" onClick={a.confirmResale} data-review-confirm>
                This resale looks right
              </button>
            ) : (
              <>
                <button type="button" className="btn-accent text-sm" onClick={a.useEstimate} data-review-use-estimate>
                  Use the estimate ({money(estimateNow)})
                </button>
                <button
                  type="button"
                  className="btn-secondary text-sm"
                  onClick={() => {
                    setTyping(false);
                    a.confirmResale();
                  }}
                  data-review-keep
                >
                  {a.state.resale.basis === "mine" ? "Use" : "Keep"} {money(resaleNow)}
                </button>
              </>
            )}
            {typing ? (
              <div className="w-56">
                <NumberField id="advisor-my-resale" label="Your resale" unit="$" value={resaleNow} onChange={(n) => a.setMine(n)} hint="What you expect it to sell for" />
              </div>
            ) : (
              <button type="button" className="btn-secondary text-sm" onClick={() => setTyping(true)} data-review-type>
                Type my own
              </button>
            )}
          </div>
        </div>
      )}

      {/* What the chosen scope reaches, and what it leaves below par with its cost in resale (PR #10's honesty, kept
          for every scope). The analysis' own plan is called "this plan"; a scope the person chose, "this scope". */}
      {!own && <Block title={a.now.plan === a.base.analysisPlan ? "What this plan reaches" : "What this scope reaches"} demo={demo}>
        <p className="mb-3 text-sm text-ink-700">
          As-is about {money(a.now.plan.asIsValue)}. Renovation can add up to {money(a.now.plan.uplift)}
          {Number.isFinite(a.now.plan.headroom) ? `, and the block will pay for about ${money(a.now.plan.headroom)} of it` : ""}.{" "}
          <span className="font-medium text-ink-900">{a.now.plan.finishAdvice}</span>
        </p>
        <ScopeLadder
          plan={a.now.plan}
          choice={choice}
          scope={a.now.plan !== a.base.analysisPlan}
          // The deal uses the scope's estimate only when the resale is that estimate; a kept or typed resale is said apart.
          afterLabel={
            a.state.resale.basis === "analysis"
              ? undefined
              : a.state.resale.basis === "estimate"
                ? a.now.plan === a.base.analysisPlan
                  ? undefined
                  : "Resale after this scope (estimate) · the deal uses this"
                : `${a.now.plan === a.base.analysisPlan ? "Resale after this plan" : "Estimate for this scope"} · the deal uses ${money(resaleNow)}, ${a.state.resale.basis === "mine" ? "your resale" : "the resale kept"}`
          }
        />
      </Block>}

      {/* The design's "Build your renovation budget" (2026-12-01, Deal Studio part 2): one compact row per part (its
          switch, the work as a chip, the typical range, the cost and an ⓘ for the rest), the prices as typical or with
          the person's crew discount, the subtotal with the reserve, and what photos cannot establish. */}
      <div className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-plan-lines>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[22px] font-bold tracking-[-0.035em] text-ink-950">Build your renovation budget</p>
            <p className="mt-0.5 max-w-2xl text-sm text-ink-500">{own ? "Adjust the scope and costs to fit your plan. Neither moves your resale value: change it yourself if this scope would sell for another price." : "Adjust the scope and costs to fit your plan. A cost never moves the resale; a change of scope asks you to review it."}</p>
            {listed && (
              <p className="mt-0.5 text-xs text-ink-500" data-plan-follows>
                {choice ? `No photos were read: the analysis' plan is your ${REPAIR_NAME[choice]} repair choice from the deal finder.` : "The analysis' plan follows the photos: each part gets the work they show it needs."}
              </p>
            )}
          </div>
          <CrewPrices studio={studio} listed={listed} />
        </div>

        <ul className="mt-4 divide-y divide-ink-100 border-t border-ink-100">
          {a.now.plan.items.map((item) => (
            <PlanLine key={item.key} item={item} studio={studio} chooseable={keys.includes(item.key)} demo={demo} untested={untested} />
          ))}
        </ul>

        {addons.length > 0 && <AddOns addons={addons} studio={studio} />}

        <div className="mt-4 space-y-1 border-t border-ink-200 pt-4 text-sm">
          {a.now.cost.addons.length > 0 && (
            <div className="flex justify-between gap-3 text-xs text-ink-500">
              <span>Of which jobs you added: {a.now.cost.addons.map((l) => l.label).join(", ")}</span>
              <span className="tabular" data-plan-addons-total>{money(a.now.cost.addons.reduce((s, l) => s + l.used, 0))}</span>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <span className="text-ink-700">Renovation subtotal</span>
            <span className="tabular font-semibold text-ink-950" data-plan-subtotal>{money(a.now.cost.rehab)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-ink-700" data-plan-reserve-label>
              + Reserve, {(x.reserve * 100).toFixed(x.reserve * 100 % 1 ? 1 : 0)}% for what photos cannot show{a.now.cost.addons.length > 0 ? ` (${OUTSIDE_RESERVE})` : ""}
            </span>
            <span className="tabular font-semibold text-ink-950" data-plan-reserve>{money(a.now.cost.linesTotal * x.reserve)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 pt-1">
            <span className="font-bold text-ink-950">Renovation + reserve</span>
            <span className="tabular text-[26px] font-bold tracking-[-0.04em] text-ink-950" data-plan-total>
              {money(live.deal.rehabWithReserve)}
              {demo && <DemoTag className="ml-2" />}
            </span>
          </div>
          <p className="pt-1 text-xs text-ink-500" data-plan-costs-note data-costs-note>
            {costsNote(stamp)}{" "}
            {own ? "With no sold prices for this house, nothing here says what a part adds to the resale." : `What a part adds to the resale is estimated with placeholder rates${demo ? " on demo sales" : ", not measured from these sales"}.`}
          </p>
        </div>
        {/* The design's "INSPECT unseen components": what photos never establish, said once under the budget. */}
        <p className="mt-4 flex gap-2.5 rounded-[12px] border border-[#ece3cf] bg-[#fbf7ee] px-4 py-3 text-xs leading-relaxed text-ink-700" data-inspect-note>
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-tight" />
          <span>
            <span className="font-bold uppercase tracking-[0.08em] text-ink-900">Inspect unseen components.</span> The roof, the structure and buried pipes and wiring are not established by photos. Repairs beyond this budget may be needed; the reserve is for them, and an inspection is how to know.
          </span>
        </p>
      </div>
    </section>
  );
}

/**
 * The prices the plan is worked at (the design's "Sample market | Crew estimate −15%"): typical prices, or with the
 * person's crew discount on labor. The discount is the person's own (My numbers, or the field beside the switch): none
 * is made up. "My crew" with no discount yet takes the person to the field.
 */
function CrewPrices({ studio, listed }: { studio: Studio; listed: boolean }) {
  const a = studio.advisor!;
  const crew = a.state.crewPct;
  // The discount to go back to: the last one set here, else My numbers' (the deal's numbers), else none.
  const [lastCrew, setLastCrew] = useState<number>(() => (crew !== 0 ? crew : (studio.inputs?.money?.crew ?? 0)));
  const pctWords = (n: number) => `${n > 0 ? "−" : "+"}${Math.round(Math.abs(n) * 1000) / 10}%`;
  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end" data-crew-prices>
      <div className="inline-flex rounded-[10px] border border-ink-200 bg-[#f4f6f2] p-1" role="group" aria-label="Prices the plan uses">
        <button type="button" aria-pressed={crew === 0} onClick={() => a.setCrew(0)} className={`rounded-[7px] px-3 py-1.5 text-xs font-semibold ${crew === 0 ? "bg-white text-ink-950 shadow-sm" : "text-ink-700 hover:text-ink-950"}`} data-crew-typical>
          Typical prices
        </button>
        <button
          type="button"
          aria-pressed={crew !== 0}
          onClick={() => {
            if (lastCrew !== 0) a.setCrew(lastCrew);
            else document.getElementById("advisor-crew")?.focus();
          }}
          className={`rounded-[7px] px-3 py-1.5 text-xs font-semibold ${crew !== 0 ? "bg-white text-ink-950 shadow-sm" : "text-ink-700 hover:text-ink-950"}`}
          data-crew-mine
        >
          My crew{crew !== 0 ? ` ${pctWords(crew)}` : lastCrew !== 0 ? ` ${pctWords(lastCrew)}` : ""}
        </button>
      </div>
      <div className="w-full sm:w-60">
        <NumberField
          id="advisor-crew"
          label={listed ? "My crew's labor is cheaper by" : "My crew is cheaper by"}
          unit="%"
          scale={100}
          value={crew}
          onChange={(n) => {
            a.setCrew(n);
            if (n !== 0) setLastCrew(Math.max(-ADVISOR_BOUNDS.crewPct.max, Math.min(ADVISOR_BOUNDS.crewPct.max, n)));
          }}
          hint={`Up to ${ADVISOR_BOUNDS.crewPct.max * 100}% (a minus means dearer); ${(listed ? CREW_HINT.listed : CREW_HINT.before).toLowerCase()}. It starts from My numbers.`}
        />
      </div>
    </div>
  );
}

/** A small picture for each part of the plan (the design's row icons): decoration only. */
const LINE_ICON: Partial<Record<CategoryKey, IconName>> = {
  kitchen: "grid",
  baths: "bath",
  flooring: "layers",
  paint: "sliders",
  exterior: "home",
  landscaping: "map",
  windows: "area",
  roof: "home",
  electrical: "sparkle",
  plumbing: "tool",
  hvac: "refresh",
  basement: "arrow-down",
};

/**
 * One row of the budget (the design's compact row, 2026-12-01): the switch, the part's name, the work as a chip (Leave /
 * Refresh / Replace to choose, or Required, Inspect, Left out), the typical range, the cost, and an ⓘ that opens the
 * rest (why, what it adds, how it was priced, the count). What changes the plan or warns stays in view: putting a part
 * back or leaving it out, a cost below the typical range, and the way back to the standard cost.
 */
function PlanLine({ item, studio, chooseable, demo, untested }: { item: PlanItem; studio: Studio; chooseable: boolean; demo: boolean; untested: boolean }) {
  const a = studio.advisor!;
  const [last, setLast] = useState<ScopeOption | null>(null);
  const [more, setMore] = useState(false);
  const option: ScopeOption = item.action === "refresh" || item.action === "replace" ? item.action : "skip";
  const on = option !== "skip";
  const cost = a.now.cost.lines.find((l) => l.key === item.key);
  // A job ticked below that is this line replaced (a new panel, a new furnace): the line is not paid for as well (RF-03).
  const replacedBy = a.now.cost.replaced.find((r) => r.key === item.key) ?? null;
  const advised = a.base.advised[item.key as CategoryKey];
  // A condo's or townhome's outside the analysis left out as the association's: it can be put back, and left out again.
  const leftOut = a.leftOut.includes(item.key) && !a.state.putBack.includes(item.key);
  const putBack = a.state.putBack.includes(item.key);
  const kind = leftOut ? "Left out · usually the association's" : item.action === "required" ? "Required" : item.action === "inspect" ? (item.costLikely > 0 ? "Not in the photos · budgeted" : "Not in the photos · check on site") : null;
  // Where RenoFlip's rough estimate says the work does not pay for itself at the cost used: said in one line, never "wrong".
  // No sold prices (a.base.own): nothing is said of what a line adds, so nothing of whether it pays either (#25).
  const note = cost && on && !a.base.own && (item.need === "refresh" || item.need === "replace") ? paysNote(a.base.basis, item.valueAdded, cost.used) : null;
  const need = kind ?? (item.need === "none" ? (a.base.own ? "Nothing to do in the photos" : "At par for the block") : item.need === "replace" ? "Needs a full replace" : "Needs a refresh");
  // A part that cannot be chosen says what it is as a chip, as the design's REQUIRED (a part left out says it in words).
  const chip = leftOut ? null : item.action === "required" ? "Required" : item.action === "inspect" ? "Inspect" : null;
  const needWords = item.action === "required" && !leftOut ? "Stays in the plan: a condition of sale" : need;
  const detailsId = `advisor-line-${item.key}-more`;
  return (
    <li className="py-3" data-plan-line={item.key} data-line-option={chooseable ? option : item.action}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 lg:grid-cols-[auto_auto_minmax(0,1fr)_11.5rem_8rem_auto] lg:items-center">
        {chooseable ? (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${item.label}: ${on ? "in the plan" : "left as it is"}`}
            onClick={() => {
              if (on) {
                setLast(option);
                a.setOption(item.key, "skip");
              } else a.setOption(item.key, last ?? (advised && advised !== "skip" ? advised : "refresh"));
            }}
            className={`mt-1 flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors lg:mt-0 ${on ? "bg-ink-950" : "bg-[#9aa3a0]"}`}
            data-line-switch
          >
            <span className={`h-5 w-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
          </button>
        ) : (
          <span className="mt-1 flex h-6 w-11 shrink-0 items-center justify-center rounded-full bg-ink-100 text-[10px] font-bold uppercase text-ink-500 lg:mt-0" title={leftOut ? "Left out: usually the association's" : item.action === "required" ? "Systems are a condition of sale and stay in the plan" : "Not seen in the photos: budgeted until you see it"}>
            {leftOut ? "Out" : item.action === "required" ? "Req" : "?"}
          </span>
        )}
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-[9px] bg-[#f1f3ef] text-ink-700 lg:flex" aria-hidden>
          <Icon name={LINE_ICON[item.key as CategoryKey] ?? "tool"} className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-ink-950">{item.label}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {chooseable ? (
              <span className="inline-flex rounded-[6px] bg-[#f1f3ef] p-0.5" role="group" aria-label={`${item.label}: what to do`}>
                {(["skip", "refresh", "replace"] as ScopeOption[]).map((o) => (
                  <button key={o} type="button" aria-pressed={option === o} onClick={() => a.setOption(item.key, o)} className={`rounded-[5px] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] ${option === o ? "bg-ink-950 text-white" : "text-ink-500 hover:text-ink-950"}`} data-line-set={o}>
                    {OPTION_WORD[o]}
                  </button>
                ))}
              </span>
            ) : (
              chip && <span className="rounded-[5px] bg-[#f1f3ef] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink-700" data-line-chip>{chip}</span>
            )}
            <span className="text-xs text-ink-500" data-line-need>
              {needWords}
              {chooseable && advised && option !== advised ? ` · the analysis: ${OPTION_WORD[advised].toLowerCase()}` : ""}
            </span>
          </div>
        </div>
        {/* Phone: the typical range, the cost and the ⓘ go on the row under the name. */}
        <div className="col-span-3 grid grid-cols-[minmax(0,1fr)_8rem_auto] items-center gap-3 lg:contents">
          <p className="min-w-0 text-xs text-ink-500" data-line-typical>
            {cost ? (
              <>
                <span className="block">Typical</span>
                <span className="tabular font-semibold text-ink-950">
                  {money(cost.costLow)}–{money(cost.costHigh)}
                </span>
                {cost.confidence === "guess" ? " · a guess, check it" : cost.confidence === "rough" ? " · a rough price" : ""}
              </>
            ) : null}
          </p>
          <div className="min-w-0">
            {cost ? (
              <NumberField id={`advisor-cost-${item.key}`} label={cost.edited !== null ? "Your cost" : "Cost"} unit="$" value={cost.used} onChange={(n) => a.setCost(item.key, item.action, n)} compact />
            ) : replacedBy ? (
              <p className="text-sm text-ink-500" data-line-replaced-cost>
                <span className="tabular line-through">{money(replacedBy.cost)}</span> not counted
              </p>
            ) : (
              <p className="text-sm text-ink-500">No cost</p>
            )}
          </div>
          <button type="button" aria-expanded={more} aria-controls={detailsId} aria-label={`More about ${item.label}`} onClick={() => setMore((v) => !v)} className={`flex h-8 w-8 items-center justify-center rounded-full border ${more ? "border-ink-950 text-ink-950" : "border-transparent text-ink-500 hover:text-ink-950"}`} data-line-more>
            <Icon name="info" className="h-4.5 w-4.5" />
          </button>
        </div>
      </div>
      {replacedBy && (
        <p className="mt-1.5 text-xs leading-relaxed text-ink-700 lg:pl-[6.5rem]" data-line-replaced>
          Replaced by the job you added below, <span className="font-semibold text-ink-950">{replacedBy.by.label}</span>: this line&apos;s {money(replacedBy.cost)} is not counted as well. Untick the job to bring this line back.
        </p>
      )}
      {/* In view: what changes the plan or warns. */}
      {(leftOut || putBack || note || cost?.countUnused || (cost && (belowTypical([cost]).length > 0 || cost.edited !== null))) && (
        <div className="mt-1.5 space-y-1 lg:pl-[6.5rem]">
          {/* Where RenoFlip's rough estimate says the work does not pay for itself: said in view, never only behind ⓘ. */}
          {note && (
            <p className="text-xs leading-relaxed text-ink-700" data-line-pays>
              {note}
              <Marks demo={demo} untested={untested} estimate={!demo} />
            </p>
          )}
          {cost?.countUnused && (
            <p className="text-[11px] leading-snug text-ink-500" data-line-count-unused>
              Your count ({countWords(cost.countUnused.qty, cost.countUnused.unit)}) prices this line only where it is priced by the {UNIT_WORDS[cost.countUnused.unit].one}; at this level it is a flat typical price.{" "}
              <button type="button" className="font-semibold text-[#b9411d] underline underline-offset-2" onClick={() => a.setCount(item.key, cost.countUnused!.unit, null)} data-line-count-clear>
                Clear your count
              </button>
            </p>
          )}

          {leftOut && (
            <button type="button" className="text-[11px] font-semibold text-[#b9411d] underline underline-offset-2" onClick={() => a.setPutBack(item.key, true)} data-line-put-back>
              Put it back: this home keeps up its own
            </button>
          )}
          {putBack && (
            <button type="button" className="text-[11px] font-semibold text-[#b9411d] underline underline-offset-2" onClick={() => a.setPutBack(item.key, false)} data-line-leave-out>
              Leave it out again: the association&apos;s
            </button>
          )}
          {/* The owner's decision (2026-11-28): any line may be priced below the typical range, said plainly. A count
              under half the estimate is said the same way (2026-11-30): its own range would not show it. */}
          {cost &&
            belowTypical([cost]).map((b) => (
              <p key={b.key} className="text-[11px] font-semibold text-thin" data-line-below-typical>
                {b.count
                  ? `Your count (${countWords(b.count.qty, b.count.unit as CountUnit)}) is under half the estimate (${countWords(b.count.estimate, b.count.unit as CountUnit)}): check it. Typical for the estimate ${money(b.low)}–${money(b.high)}.`
                  : `${cost.edited !== null ? "Your cost" : "With your crew's discount, the cost"} is below the typical range for this work (${money(cost.costLow)}–${money(cost.costHigh)}).`}
              </p>
            ))}
          {cost && cost.edited !== null && (
            <button type="button" className="text-[11px] font-semibold text-[#b9411d] underline underline-offset-2" onClick={() => a.setCost(item.key, item.action, null)} data-line-cost-reset>
              Back to {money(cost.standard)}
            </button>
          )}
        </div>
      )}
      <div id={detailsId} hidden={!more} className="mt-2 space-y-1.5 rounded-[10px] bg-[#f7f8f6] px-4 py-3 lg:ml-[6.5rem]" data-line-details>
        <p className="text-xs leading-relaxed text-ink-700" data-line-reason>
          {item.reason}
          {item.reasonEstimate && <Marks demo={demo} untested={untested} estimate={!demo} />}
        </p>
        {item.valueAdded > 0 && !a.base.own && (
          <p className="text-xs text-ink-700" data-line-adds>
            Adds about <span className="tabular font-semibold text-ink-950">{money(item.valueAdded)}</span> to the resale
            <Marks demo={demo} untested={untested} estimate={!demo} />
          </p>
        )}
        {cost?.how && (
          <p className="text-[11px] leading-snug text-ink-500" data-line-how>
            {cost.how}
            {cost.edited === null && a.state.crewPct > 0 && typeof cost.labor === "number" ? ` Your crew's ${Math.round(a.state.crewPct * 1000) / 10}% comes off its labor (${Math.round(cost.labor * 100)}% of it).` : ""}
          </p>
        )}
        {cost?.sized && COUNT_UNITS.includes(cost.sized.unit as CountUnit) && (cost.estimated || cost.count) && <CountField item={item} studio={studio} line={cost} />}
      </div>
    </li>
  );
}

/** Words for the thing a line is counted in: "windows", "roofing squares". */
const countName = (unit: keyof typeof UNIT_WORDS) => UNIT_WORDS[unit].many;

/**
 * A line sized by an estimate (the number of windows, the roof's squares, the siding's or a basement's area, an assumed
 * number of bathrooms): the person's own count, kept as a count (2026-11-30 review). It prices the line at the list's
 * price for one wherever the line is priced by that unit, the crew discount still comes off its labor share, and the
 * typical range is the one for that count. "Back to the estimate" clears it.
 */
function CountField({ item, studio, line }: { item: PlanItem; studio: Studio; line: CostLine }) {
  const a = studio.advisor!;
  const sized = line.sized!;
  const unit = sized.unit as CountUnit;
  const mine = line.count;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  // "the number of windows", "the siding's area": what the person is changing.
  const what = unit === "siding" ? "siding's area, in sq ft" : unit === "basement" ? "basement's size, in sq ft" : `number of ${countName(unit)}`;
  const estimate = item.sized?.qty ?? sized.qty;
  if (!mine && !open)
    return (
      <button type="button" className="mt-1 text-[11px] font-semibold text-[#b9411d] underline underline-offset-2" onClick={() => setOpen(true)} data-line-count-open>
        Change the {what}
      </button>
    );
  const shown = draft ?? String(mine ? mine.qty : estimate);
  // Windows, bathrooms and roofing squares are counted in whole ones; an area may be any number.
  const whole = WHOLE_COUNT_UNITS.includes(unit);
  const readable = (t: string) => {
    const v = Number(t.replace(/[,\s]/g, ""));
    return t.trim() !== "" && Number.isFinite(v) && v >= 0 && v <= 100_000 && (!whole || Number.isInteger(v)) ? v : null;
  };
  const ok = readable(shown) !== null;
  const id = `advisor-count-${item.key}`;
  return (
    <div className="mt-2" data-line-count>
      <label className="mb-1 block text-[11px] font-semibold text-ink-700" htmlFor={id}>
        {unit === "siding" || unit === "basement" ? `The ${what}` : `Your ${what}`}
      </label>
      <input
        id={id}
        inputMode={whole ? "numeric" : "decimal"}
        className="w-28 rounded-[8px] border border-[#dde0dc] bg-white px-2.5 py-1.5 text-sm font-semibold text-ink-900 tabular"
        value={shown}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value);
          const typed = readable(e.target.value);
          if (typed !== null) a.setCount(item.key, unit, typed);
        }}
      />
      <p className="mt-1 text-[11px] text-ink-500" data-line-count-note>
        {!ok
          ? whole
            ? "Type a whole number."
            : "Type a number."
          : mine
            ? `${countWords(mine.qty, unit)} (your count) × ${money(sized.price)} = ${money(mine.qty * sized.price)}${line.edited !== null ? "; the cost you typed is used instead" : a.state.crewPct > 0 ? ", less your crew's discount on its labor" : ""}.`
            : `The estimate: ${countWords(estimate, unit)}.`}
      </p>
      {mine && (
        <button
          type="button"
          className="mt-1 text-[11px] font-semibold text-[#b9411d] underline underline-offset-2"
          onClick={() => {
            setDraft(null);
            setOpen(false);
            a.setCount(item.key, unit, null);
          }}
          data-line-count-reset
        >
          Back to the estimate ({countWords(estimate, unit)})
        </button>
      )}
    </div>
  );
}

/**
 * The jobs photos cannot show, priced for this house from the price list. None is in the budget unless the person adds
 * it, and nothing here says the house needs one: an age only makes a job common.
 */
function AddOns({ addons, studio }: { addons: HouseAddOn[]; studio: Studio }) {
  const a = studio.advisor!;
  const on = new Set(a.state.addons);
  // Folded, as the design keeps the budget to its rows; open where a job is already in the budget.
  const [open, setOpen] = useState(() => a.state.addons.length > 0);
  const yearUnknown = addons.some((x) => x.common === null);
  // The jobs the house's age makes common (RenoFlip's own rule of thumb), then the others; the list's order within each.
  const common = addons.filter((x) => x.common === true);
  const other = addons.filter((x) => x.common !== true);
  const row = (x: HouseAddOn) => {
    const covered = coveredBy(a.now.plan, x);
    const checked = on.has(x.id) && !covered;
    const used = afterCrew(x.cost, a.state.crewPct, x.labor);
    // Ticked, and the plan line it is the "replace" of does less: it takes that line's place (RF-03).
    const instead = checked ? takesPlaceOf(a.now.cost, x.id) : null;
    return (
      <li key={x.id} data-addon={x.id} data-addon-on={checked ? "true" : "false"} data-addon-covered={covered ? "true" : undefined}>
        <label className={`flex items-start gap-2.5 text-sm ${covered ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[#141820]" checked={checked} disabled={!!covered} onChange={() => a.toggleAddOn(x.id)} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-ink-950">{x.label}</span>
              <span className="tabular font-semibold text-ink-950" data-addon-cost>{covered ? "In the plan" : money(used)}</span>
            </span>
            <span className="block text-xs text-ink-500">
              {covered ? (
                <span data-addon-covered-why>Already in the plan as the {covered} line, so it is not counted twice.</span>
              ) : (
                <>
                  {x.what} Typical {money(x.low)}–{money(x.high)}
                  {x.confidence === "guess" ? " · a guess, check it" : x.confidence === "rough" ? " · a rough price" : ""}.
                  {instead && (
                    <span className="mt-0.5 block font-medium text-ink-700" data-addon-replaces>
                      Takes the place of the {instead.label} line: its {money(instead.cost)} is not counted as well.
                    </span>
                  )}
                </>
              )}
            </span>
          </span>
        </label>
      </li>
    );
  };
  return (
    <details className="group mt-5 rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} data-addons>
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-3 gap-y-1 [&::-webkit-details-marker]:hidden" data-addons-toggle>
        <span className="text-sm font-bold text-ink-950" data-addons-title>{ADDONS_TITLE}</span>
        <span className="text-xs font-semibold text-ink-700">
          {a.now.cost.addons.length > 0 ? `${a.now.cost.addons.length} added · ` : ""}
          {addons.length} to choose from
          <Icon name="chevron-down" className="ml-1 inline h-3.5 w-3.5 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <p className="mt-2 text-xs text-ink-500">
        {ADDONS_NOTE}
        {yearUnknown ? " The year this house was built is not known, so none is marked as common for its age." : ""}
      </p>
      {common.length > 0 && (
        <div className="mt-3" data-addons-common>
          <p className="text-xs font-bold text-ink-900">{ADDONS_COMMON_TITLE}</p>
          <p className="text-[11px] text-ink-500">{ADDONS_COMMON_NOTE}</p>
          <ul className="mt-2 grid gap-x-6 gap-y-2 md:grid-cols-2">{common.map(row)}</ul>
        </div>
      )}
      {other.length > 0 && (
        <div className="mt-3" data-addons-other>
          <p className="text-xs font-bold text-ink-900">{ADDONS_OTHER_TITLE}</p>
          <ul className="mt-2 grid gap-x-6 gap-y-2 md:grid-cols-2">{other.map(row)}</ul>
        </div>
      )}
    </details>
  );
}

/**
 * The resale of each approach against the comparable sales (the "Resale & comps" tab): how many of the sold homes, as
 * adjusted (adjustedWords), sold at or above it; on demo data, the sales by the condition they sold in.
 */
export function CompsForPlan({ studio, report, demo, untested }: { studio: Studio; report: Report; demo: boolean; untested: boolean }) {
  const a = studio.advisor;
  const x = studio.inputs;
  const asking = report.deal.purchasePrice;
  const cards = useMemo(() => (a && x ? approaches(a.base, x, a.state.crewPct, asking, a.state.addons, a.state.counts) : []), [a, x, asking]);
  // No sold prices: there is nothing to hold a resale against.
  if (!a || !x || a.base.own) return null;
  const comps = report.arv.comps;
  const rows = [{ label: "Your scope now", value: studio.resale, estimate: resaleIsEstimate(a.base, a.state) }, ...cards.map((c) => ({ label: c.label, value: c.resale, estimate: c.estimated }))];
  const groups = demo ? compsByCondition(comps) : [];
  return (
    <div className="rounded-[14px] border border-ink-200 bg-white p-5" data-comps-for-plan>
      <p className="text-[17px] font-bold tracking-tight text-ink-900">The resale of each approach, against the sold homes</p>
      <p className="mt-1 text-sm text-ink-500" data-comps-adjusted>Each sale is {adjustedWords(comps)}. A resale that few of them reached asks for a closer look.</p>
      <ul className="mt-3 divide-y divide-ink-100 text-sm">
        {rows.map((r) => {
          const s = compsAtOrAbove(comps, r.value);
          return (
            <li key={r.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
              <span className="font-semibold text-ink-900">{r.label}</span>
              <span className="text-ink-700">
                <span className="tabular font-semibold text-ink-950">{money(r.value)}</span>
                <Marks demo={demo} untested={untested} estimate={r.estimate && !demo} /> · {s.atOrAbove} of {s.total} similar homes sold at or above this
              </span>
            </li>
          );
        })}
      </ul>
      {groups.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-ink-700">The demo sales by the condition they sold in (adjusted to this house):</p>
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-700">
            {groups.map((g) => (
              <li key={g.condition}>
                {g.condition}: {g.count} · middle {money(g.median)} <DemoTag />
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-xs text-ink-500">{APPROACHES.length} approaches; the adjusted prices rest on the comps&apos; own adjustments, whose rates are placeholders.</p>
    </div>
  );
}
