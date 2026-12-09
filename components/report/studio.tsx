"use client";

import type { ZipSignals } from "@/lib/data/zip-stats";
import { useMemo, useState } from "react";
import type { Report } from "@/lib/engine/types";
import type { CategoryKey, PlanAction, RenovationPlan, ScopeOption } from "@/lib/engine/renovation";
import { STUDIO_BOUNDS, clampInputs, houseOfReport, liveNumbers, liveReport, moneyWhose, monthsRuleWords, sameInputs, studioBase, withMoney, type LiveNumbers, type StudioInputs, type StudioNumber } from "@/lib/engine/studio";
import { SCOPE_WORDS, monthsFor, sameMoney, scopeWeight, type MoneyTerms, type ScopeWeight } from "@/lib/engine/money";
import { NumbersLine, StudioMoney, TakeMine } from "@/components/numbers/studio-money";
import {
  advisorBase,
  advisorLive,
  approachChoices,
  approachOf,
  applyWholeScope,
  changeScope,
  choiceKeys,
  cleanAdvisor,
  defaultAdvisor,
  estimateFor,
  followedWeight,
  sameAdvisor,
  scopeCost,
  scopeNotes,
  withPutBack,
  type AdvisorBase,
  type AdvisorLive,
  type AdvisorState,
  type LineCount,
  type ApproachId,
  type ScopeMap,
} from "@/lib/engine/advisor";
import type { OpenScenario, StoredAdvisor } from "@/lib/api/scenario";
import { saveScenario } from "@/app/app/deals/actions";
import { DemoTag, EstMark } from "@/components/ui/demo";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";
import { TONE, lossText } from "@/components/ui/tone";
import { dealTone, meetsTarget, offerGap, wholeOffer } from "@/lib/engine/deal-line";
import { resaleWords } from "./resale";
import { OpenAt } from "@/components/finder/open-at";
import { ListedBy } from "@/components/finder/listed-by";
import { offerAdvice } from "@/lib/engine/offer-advice";
import { listingOffer } from "@/lib/listing/listing-offer";
import type { ListingInfo } from "@/lib/listing/fetch-listing";

/** Deal Studio's renovation advisor for one result (null: Quick numbers, or a plan saved before the advisor). */
export interface AdvisorUi {
  /** The base the scope is worked on: the analysis', with the outside lines the person put back (withPutBack). */
  base: AdvisorBase;
  /** The outside lines the analysis left out as the association's (a condo, a townhome that pays one): each can be put back. */
  leftOut: CategoryKey[];
  state: AdvisorState;
  now: AdvisorLive;
  /** The approach the chosen scope is, if it is one. */
  approach: ApproachId | null;
  /** The scope or the resale differs from the analysis'. */
  changed: boolean;
  setOption: (key: CategoryKey, option: ScopeOption) => void;
  setCost: (key: CategoryKey, action: PlanAction, cost: number | null) => void;
  setCrew: (pct: number) => void;
  /** Add an optional job to the budget, or take it out again. */
  toggleAddOn: (id: string) => void;
  /** The person's own count for a line priced by an estimated quantity; null goes back to the estimate. */
  setCount: (key: CategoryKey, unit: LineCount["unit"], qty: number | null) => void;
  /** Put an outside line the analysis left out back in the plan (this home keeps up its own), or leave it out again. */
  setPutBack: (key: CategoryKey, back: boolean) => void;
  /** Apply an approach or another whole scope: its estimated resale is applied, and the review notice opens. */
  applyScope: (choices: ScopeMap) => void;
  applyApproach: (id: ApproachId) => void;
  useEstimate: () => void;
  /** Close the review notice, keeping the resale as it is. */
  confirmResale: () => void;
  /** The person's own resale (the review stays open while they type). */
  setMine: (value: number) => void;
}

export interface Studio {
  /** False: the deal is shown as analysed and cannot be changed (why says why). */
  editable: boolean;
  why: "saved-before" | "numbers-differ" | "no-deal" | null;
  /** The analysis' own inputs (when editable). */
  analysed: StudioInputs | null;
  inputs: StudioInputs | null;
  set: (key: StudioNumber, value: number) => void;
  setAll: (next: StudioInputs) => void;
  /** The itemised money of this one deal (a deal worked out with it). */
  setMoney: (next: MoneyTerms) => void;
  /** "Work it again with my current numbers": the person's numbers in place of the deal's, on the screen only. `from`: theirs, or the typical ones. */
  takeMine: (mine: MoneyTerms, from: "mine" | "typical") => void;
  /** The numbers the deal's itemised lines are compared with for their marks: the analysis', or the ones taken over. */
  moneyBase: { money: MoneyTerms; from: "mine" | "typical" | null } | null;
  /**
   * The months follow the scope chosen in the advisor (My numbers' months for that kind of work), because the person
   * has not set the timeline by hand: the kind of work they follow. Null: they are the analysis' or the person's own.
   */
  monthsFollow: ScopeWeight | null;
  reset: () => void;
  /** The inputs differ from the analysis'. */
  changed: boolean;
  live: LiveNumbers | null;
  /** The result to show: the live deal in place of the analysed one when editable, the result itself otherwise. */
  shown: Report;
  /** The base renovation and resale the live deal is worked on. */
  rehab: number;
  resale: number;
  /** The renovation advisor, where the result has one. */
  advisor: AdvisorUi | null;
  /** What to send to save the scenario: version 2 ({ inputs, advisor }) where the advisor exists, else the inputs. */
  toSave: () => unknown;
  /** The screen holds what `held` holds (a saved scenario, or null for the analysis' own numbers). */
  holds: (held: OpenScenario | null) => boolean;
}

/** The advisor's state as sent to the server (lib/api/scenario.ts advisorInput). */
function advisorToSend(s: AdvisorState): StoredAdvisor {
  return {
    choices: Object.entries(s.choices).map(([key, option]) => ({ key: key as CategoryKey, option: option! })),
    costs: s.costs.map((c) => ({ key: c.key, action: c.action as StoredAdvisor["costs"][number]["action"], cost: c.cost })),
    crewPct: s.crewPct,
    ...(s.addons.length ? { addons: [...s.addons] } : {}),
    ...(s.counts.length ? { counts: s.counts.map((c) => ({ ...c })) } : {}),
    ...(s.putBack.length ? { putBack: [...s.putBack] } : {}),
    resale: s.resale,
    reviewOpen: s.reviewOpen,
  };
}

/**
 * Deal Studio's state for one result: the analysis' inputs, the person's, the renovation scope where the result has a
 * plan, and the deal worked again from them in the browser (lib/engine/studio.ts, lib/engine/advisor.ts). `stored`: a
 * saved scenario to open on.
 */
export function useStudio(report: Report, demo: boolean, stored?: OpenScenario | null, plan?: RenovationPlan | null): Studio {
  const base = useMemo(() => studioBase(report), [report]);
  const analysed = base.editable ? base.inputs : null;
  const ab = useMemo(() => (base.editable ? advisorBase(report, plan, base) : null), [base, report, plan]);
  const adv = ab && ab.ok ? ab.base : null;
  // What the person changed, kept apart from the base it was changed on: a result's base can change under the same
  // screen (no sold prices: the deal exists once they enter their resale value, and is worked again when they change
  // it, lib/engine/own-resale.ts), and what they set must stay while the rest follows the new base.
  const [inputsSet, setInputsSet] = useState<StudioInputs | null>(() => (base.editable ? clampInputs(stored?.inputs ?? base.inputs) : null));
  const raw = useMemo(() => (base.editable ? (inputsSet ?? base.inputs) : null), [base, inputsSet]);
  /** Change the inputs from what they are now (the base's own where none were set). */
  const setInputs = (change: StudioInputs | null | ((was: StudioInputs | null) => StudioInputs | null)) =>
    setInputsSet((was) => (typeof change === "function" ? change(base.editable ? (was ?? base.inputs) : was) : change));
  const [stateSet, setStateSet] = useState<AdvisorState | null>(() => (adv ? cleanAdvisor(adv, stored?.advisor ?? defaultAdvisor(adv)) : null));
  const state = useMemo(() => (adv ? cleanAdvisor(adv, stateSet ?? defaultAdvisor(adv)) : null), [adv, stateSet]);
  /** Change the advisor's state from what it is now (the state as held to the base in force). */
  const setState = (change: (s: AdvisorState | null) => AdvisorState | null) => setStateSet((was) => change(adv ? cleanAdvisor(adv, was ?? defaultAdvisor(adv)) : was));
  // The timeline is the person's own once they move it, or when a saved scenario is opened (it kept its months).
  const [monthsMine, setMonthsMine] = useState<boolean>(() => !!stored);
  // The person's numbers, once taken over for this deal ("Work it again with my current numbers").
  const [taken, setTaken] = useState<{ money: MoneyTerms; from: "mine" | "typical" } | null>(null);
  const sqft = report.subject?.sqft;
  // While the person has not moved the timeline, the months follow the renovation scope (advisor.ts scopeInputs): the
  // analysis' own scope keeps the analysis' months, and another scope takes the months My numbers gives its kind of
  // work, on the screen, on the approach cards and in the search for the best scope alike.
  const scoped = useMemo<StudioInputs | null>(() => (raw && raw.money && adv && !monthsMine ? { ...raw, follow: { months: raw.months } } : raw), [raw, adv, monthsMine]);
  const asking = report.deal.purchasePrice;
  // The scope is worked on the analysis' base with the outside lines the person put back (the same on the server).
  const backKey = state ? state.putBack.join("|") : "";
  const eff = useMemo(() => (adv ? withPutBack(adv, backKey ? (backKey.split("|") as CategoryKey[]) : []) : null), [adv, backKey]);
  // The analysed price is passed so a different price is called "your price", never the asking price.
  const now = useMemo(() => (eff && state && scoped ? advisorLive(eff, scoped, state, asking) : null), [eff, state, scoped, asking]);
  // The inputs the deal on screen is worked out with: the months as they follow the scope, where they do.
  const inputs = now ? now.inputs : scoped;
  const monthsFollow: ScopeWeight | null = eff && state && scoped ? followedWeight(eff, scoped, state.choices) : null;
  const live = useMemo(() => (now ? now.live : base.editable && inputs ? liveNumbers(base.rehab, base.resale, inputs, asking) : null), [now, base, inputs, asking]);
  const advChanged = !!(adv && state && !sameAdvisor(adv, state, defaultAdvisor(adv)));
  const shown = useMemo(() => {
    if (!live) return report;
    if (!now || !advChanged || !state) return liveReport(report, live.deal, { demo });
    return liveReport(report, live.deal, { demo, scope: scopeNotes(eff!, state, now) });
  }, [report, live, now, advChanged, state, eff, demo]);
  const inputsChanged = !!(analysed && inputs && !sameInputs(analysed, inputs));
  const changed = inputsChanged || advChanged;

  // A state's own base, worked out from the state itself inside each update (never a stale one).
  const effOf = (s: AdvisorState) => withPutBack(adv!, s.putBack);
  const advisor: AdvisorUi | null =
    adv && eff && state && now
      ? {
          base: eff,
          leftOut: adv.basis.shared ?? [],
          state,
          now,
          approach: approachOf(eff, state.choices),
          changed: advChanged,
          setOption: (key, option) => setState((s) => (s ? changeScope(effOf(s), s, { ...s.choices, [key]: option }) : s)),
          setCost: (key, action, cost) =>
            setState((s) => {
              if (!s) return s;
              const costs = s.costs.filter((c) => !(c.key === key && c.action === action));
              return cleanAdvisor(adv, { ...s, costs: cost === null ? costs : [...costs, { key, action, cost }] });
            }),
          setCrew: (pct) => setState((s) => (s ? cleanAdvisor(adv, { ...s, crewPct: pct }) : s)),
          toggleAddOn: (id) => setState((s) => (s ? cleanAdvisor(adv, { ...s, addons: s.addons.includes(id) ? s.addons.filter((a) => a !== id) : [...s.addons, id] }) : s)),
          setCount: (key, unit, qty) => setState((s) => (s ? cleanAdvisor(adv, { ...s, counts: [...s.counts.filter((c) => c.key !== key), ...(qty === null ? [] : [{ key, unit, qty }])] }) : s)),
          // Put back at the work the photos say it needs (the resale stays: the line is brought to par); left out again,
          // its choice goes. Either is a change of scope, worked as any other.
          setPutBack: (key, back) =>
            setState((s) => {
              if (!s) return s;
              const putBack = back ? [...s.putBack.filter((k) => k !== key), key] : s.putBack.filter((k) => k !== key);
              const next = withPutBack(adv, putBack);
              const choices = { ...s.choices };
              delete choices[key];
              if (back && next.advised[key]) choices[key] = next.advised[key];
              return cleanAdvisor(adv, changeScope(next, { ...s, putBack }, choices));
            }),
          applyScope: (choices) => setState((s) => (s ? applyWholeScope(effOf(s), s, choices) : s)),
          applyApproach: (id) => setState((s) => (s ? applyWholeScope(effOf(s), s, approachChoices(effOf(s), id)) : s)),
          useEstimate: () => setState((s) => (s ? { ...s, resale: { basis: "estimate", value: estimateFor(effOf(s), s.choices) }, reviewOpen: false } : s)),
          confirmResale: () => setState((s) => (s ? { ...s, reviewOpen: false } : s)),
          // The review stays open while the person types (the field is in it); "Use $X" there closes it.
          setMine: (value) => setState((s) => (s ? cleanAdvisor(adv, { ...s, resale: { basis: "mine", value } }) : s)),
        }
      : null;

  return {
    editable: base.editable,
    why: base.editable ? null : base.why,
    analysed,
    inputs,
    set: (key, value) => {
      if (key === "months") setMonthsMine(true);
      setInputs((was) => (was ? clampInputs({ ...was, [key]: value }) : was));
    },
    setAll: (next) => setInputs(clampInputs(next)),
    // A changed line makes the numbers this deal's own; numbers that are back to the analysis' or to the ones taken
    // over are called theirs again.
    setMoney: (next) =>
      setInputs((was) => {
        if (!was) return was;
        const from = taken && sameMoney(next, taken.money) ? taken.from : analysed?.money && sameMoney(next, analysed.money) ? analysed.moneyFrom : undefined;
        const { moneyFrom: _was, ...rest } = was;
        void _was;
        return clampInputs({ ...rest, money: next, ...(from ? { moneyFrom: from } : {}) });
      }),
    moneyBase: taken ? taken : analysed?.money ? { money: analysed.money, from: analysed.moneyFrom ?? null } : null,
    takeMine: (mine, from) => {
      setTaken({ money: mine, from });
      // The months become the person's for the analysis' kind of work, unless they set the timeline by hand (another
      // scope then follows from there, as above).
      const kind = scopeWeight(adv ? scopeCost(adv.analysisPlan, { costs: [], crewPct: 0 }).rehab : base.editable ? base.rehab : 0, sqft);
      setInputs((was) => {
        if (!was) return was;
        const over = withMoney(was, mine, houseOfReport(report), from);
        return monthsMine ? over : clampInputs({ ...over, months: monthsFor(mine, kind) });
      });
      // Their crew's prices too, where the result has a renovation to price.
      if (adv) setState((s) => (s ? cleanAdvisor(adv, { ...s, crewPct: mine.crew }) : s));
    },
    monthsFollow,
    reset: () => {
      setInputsSet(null);
      setStateSet(null);
      setMonthsMine(false);
      setTaken(null);
    },
    changed,
    live,
    shown,
    rehab: now ? now.cost.rehab : base.editable ? base.rehab : 0,
    resale: now ? now.resale : base.editable ? base.resale : report.deal.arv,
    advisor,
    // What is sent is the months as worked out, without the rule they followed (the server takes them as they are).
    toSave: () => {
      if (!inputs) return inputs;
      const { follow: _rule, ...sent } = inputs;
      void _rule;
      return adv && state ? { inputs: sent, advisor: advisorToSend(state) } : sent;
    },
    holds: (held) => {
      if (!analysed || !inputs) return true;
      const heldInputs = held?.inputs ?? analysed;
      if (!sameInputs(heldInputs, inputs)) return false;
      if (!adv || !state) return true;
      const heldState = held?.advisor ? cleanAdvisor(adv, held.advisor) : defaultAdvisor(adv);
      return sameAdvisor(adv, heldState, state);
    },
  };
}

/** Keys of the lines a scope can choose (re-exported for the panel). */
export { choiceKeys };

const pctText = (n: number | null, digits = 1) => (n === null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(digits)}%`);

/** What a field shows: dollars with commas; percents as used, to two places at most (12.5, not 13). */
function fieldText(value: number, unit: "$" | "%" | "$/mo", scale: number): string {
  return unit === "%" ? String(Number((value * scale).toFixed(2))) : Math.round(value * scale).toLocaleString("en-US");
}

/** What a typed field reads as, or null when it does not read as a number. */
function readTyped(text: string): number | null {
  const n = Number(text.replace(/[$,%\s]/g, ""));
  return text.trim() !== "" && Number.isFinite(n) ? n : null;
}

/**
 * A number field that lets the person type freely and takes the number when it reads as one. While it is being typed
 * in, a note under it says the number actually used whenever that is not what the field shows (held to its range, or
 * not read as a number at all), so the screen never shows one number and works with another.
 */
export function NumberField({ id, label, value, onChange, unit, scale = 1, disabled, hint, compact = false }: { id: string; label: string; value: number; onChange: (n: number) => void; unit: "$" | "%" | "$/mo"; scale?: number; disabled?: boolean; hint?: string; /** A row's field (the budget's cost): the label read out but not shown, a slimmer box. */ compact?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const prefix = unit === "$" || unit === "$/mo" ? "$" : "";
  const suffix = unit === "%" ? "%" : unit === "$/mo" ? "/mo" : "";
  const used = fieldText(value, unit, scale);
  const typed = draft === null ? null : readTyped(draft);
  const differs = draft !== null && (typed === null || Math.abs(typed / scale - value) > 1e-9);
  return (
    <div className="min-w-0">
      <label className={compact ? "sr-only" : "mb-1.5 block text-xs font-semibold text-ink-700"} htmlFor={id}>
        {label}
      </label>
      <div className={`studio-field flex items-center rounded-[10px] border border-[#dde0dc] bg-white ${disabled ? "opacity-60" : ""}`}>
        {prefix && <span className="pl-3 text-sm text-ink-500">{prefix}</span>}
        <input
          id={id}
          inputMode="decimal"
          disabled={disabled}
          aria-describedby={differs ? `${id}-used` : undefined}
          className={`w-full min-w-0 bg-transparent px-3 text-[15px] font-semibold text-ink-900 tabular ${compact ? "py-1.5 text-right" : "py-2"}`}
          value={draft ?? used}
          // Nothing is reformatted on focus: a field rewritten as it gets focus loses its selection, and what is typed
          // over it lands after the old number ("60,000" + "80000" read as $6,000,080,000).
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = readTyped(e.target.value);
            if (n !== null) onChange(n / scale);
          }}
        />
        {suffix && <span className="pr-3 text-sm text-ink-500">{suffix}</span>}
      </div>
      {differs ? (
        <p id={`${id}-used`} className="mt-1 text-[11px] font-semibold text-thin" data-field-used>
          {typed === null ? "Not read as a number: using" : "Using"} {prefix}
          {used}
          {suffix}
        </p>
      ) : (
        hint && <p className="mt-1 text-[11px] text-ink-500">{hint}</p>
      )}
    </div>
  );
}

/** One figure of the lab: a label, the number, and a line under it. */
function Figure({ label, value, sub, tag, est, data }: { label: string; value: string; sub: string; tag?: boolean; /** Rests on the resale estimate from real sold prices. */ est?: boolean; data: string }) {
  return (
    <div className="min-w-0" data-lab={data}>
      <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-ink-500">
        {label}
        {tag ? <DemoTag /> : est ? <EstMark /> : null}
      </p>
      <p className="tabular mt-1 text-xl font-bold tracking-tight text-ink-950">{value}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-ink-500">{sub}</p>
    </div>
  );
}

/**
 * The offer lab (the design's "Your purchase price" panel): the price paid, with a slider and "Use maximum offer";
 * the resale it is worked against (never moved by these numbers), the cash it needs, the return on cost and on cash;
 * the timeline, and what one more month costs; the target and every assumption, to change. All worked in the browser:
 * nothing here asks the server.
 */
export function OfferLab({ studio, report, demo, untested = false, priceWhat, listing = null, zipMarket = null }: { studio: Studio; report: Report; demo: boolean; /** The zip code's market statistics (lib/data/zip-stats.ts). */ zipMarket?: ZipSignals | null; /** The listing the asking price is from: where to open is worked from it (lib/listing/listing-offer.ts). Absent: a price typed in. */ listing?: ListingInfo | null; /** Real sold prices: what rests on the resale estimate carries "est." (not a resale the person typed, nor their own value). */ untested?: boolean; priceWhat: string }) {
  const [open, setOpen] = useState(false);
  const asking = report.deal.purchasePrice;
  // The resale's own words: the analysis', or (a changed scope) where it comes from now.
  const resale = resaleWords(studio.shown.deal);
  // Real sold prices: the most to offer, the resale and the returns rest on the resale estimate ("est."), unless the
  // resale is one the person typed or their own value (no sold prices).
  const labEst = untested && !demo && studio.shown.deal.resaleChoice !== "mine" && studio.shown.deal.resaleBasis !== "own";
  if (!studio.editable || !studio.inputs || !studio.live) {
    return (
      <div className="card flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4" data-price-bar data-studio-readonly>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#fff1ea] text-[#c8431f]">
            <Icon name="lock" className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-bold text-ink-900">Asking price {money(asking)}</p>
            <p className="text-xs text-ink-500">{priceWhat}</p>
          </div>
        </div>
        <p className="text-sm text-ink-700 sm:ml-auto sm:max-w-xl">
          {studio.why === "saved-before"
            ? "This deal was saved before RenoFlip kept its assumptions, so it shows the numbers as analyzed and cannot be changed here. Analyze the house again to work with the price, the timeline and the assumptions."
            : "These numbers can only be shown as they were analyzed."}
        </p>
      </div>
    );
  }
  const x = studio.inputs;
  const live = studio.live;
  const sliderMax = Math.max(100_000, Math.ceil((Math.max(asking, studio.resale) * 1.25) / 10_000) * 10_000);
  const maxOffer = live.deal.maxAllowableOffer;
  // How the price stands against the most to offer: the same comparison as the deal line's (lib/engine/deal-line.ts).
  const gap = offerGap(x.purchase, maxOffer, meetsTarget(live.deal));
  const atAsking = Math.abs(x.purchase - asking) < 0.5;
  // Where to open (2026-12-01): from the listing's own asking price and page, under the most to offer as it stands now.
  // "What similar homes sold for" is said of the resale only where it comes from sold prices (not the person's own).
  const resaleFromSales = studio.shown.deal.resaleChoice !== "mine" && studio.shown.deal.resaleBasis !== "own";
  const opening = listing && !demo ? listingOffer({ listing, maxOffer, value: resaleFromSales ? { arv: live.deal.arv, repair: live.deal.rehabWithReserve } : null, asOf: report.asOf, zipMarket }) : null;
  const openAdvice = opening && "signals" in opening ? offerAdvice(opening.signals) : null;
  // Said beside it: the asking price it is worked from, where that is not the price analysed; a copy's, where it is one.
  const listed = opening && "signals" in opening ? opening.signals.asking : null;
  // What came from Find deals' search, and which day's; else (none carried) where to see the zip code's market.
  const fromSearch = opening && "signals" in opening ? opening.fromSearch : null;
  const searchDay = fromSearch ? new Date(`${fromSearch.at}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
  const leftDay = listing?.marketLeft ? new Date(`${listing.marketLeft.at}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
  // RentCast's zip code figures, where the analysis read them: which zip code and which month.
  const fromZip = opening && "signals" in opening ? opening.fromZip : null;
  const zipMonth = fromZip ? new Date(`${fromZip.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const zipLine = fromZip ? ` Homes listed in ${fromZip.zip}: RentCast's market figures for ${zipMonth}.` : "";
  const openFooter = (fromSearch
    ? `From your Find deals search of ${searchDay}: ${fromSearch.used.join(", ")}. The rest is this analysis's own (its most to offer, its resale, and the listing page where it was read), so the figure can differ from that search's.`
    : listing?.marketLeft?.why === "old"
      ? `Your Find deals search of ${leftDay} is more than a week old, so its zip code's figures were left out. Search again in Find deals to have them here.`
      : listing?.marketLeft
        ? "The Find deals figures that came with this home could not be checked as your own search's, so they were left out."
        : "Find deals works it out from its own search, so its figure can differ.") + zipLine;
  const openNotes = [
    ...(listed !== null && Math.abs(listed - asking) > asking * 0.005 ? [`Worked from the listing's asking price, ${money(listed)}, not the ${money(asking)} analysed here.`] : []),
    // Only where the price is the copy's own and the copy does not say it is the listing for sale now: a home from Find
    // deals, or one found in the for-sale records after its site refused the link, has the records' price.
    ...(listing?.readFrom && !listing.readFrom.current && listing.read?.via !== "finder" && listing.read?.via !== "records" ? [`That price is from a copy of the listing on ${listing.readFrom.host}, which may be out of date.`] : []),
    ...(fromSearch && fromSearch.at !== report.asOf.slice(0, 10) ? [`With figures from your Find deals search of ${searchDay}.`] : []),
  ];
  return (
    <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-price-bar data-offer-lab>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="min-w-0">
          <label htmlFor="studio-purchase" className="text-sm font-bold text-ink-900">
            Your purchase price
          </label>
          <p className="mt-0.5 text-xs text-ink-500" data-lab-asking>
            {priceWhat}: {money(asking)}
            {!atAsking && (
              <button type="button" className="ml-2 font-semibold text-[#b9411d] underline underline-offset-2" onClick={() => studio.set("purchase", asking)}>
                back to it
              </button>
            )}
          </p>
          <PriceInput value={x.purchase} onChange={(n) => studio.set("purchase", n)} />
          <input
            type="range"
            aria-label="Purchase price"
            aria-valuetext={money(x.purchase)}
            id="studio-purchase-range"
            className="mt-3 w-full accent-[#e8572c]"
            min={0}
            max={sliderMax}
            step={1_000}
            value={Math.min(sliderMax, Math.round(x.purchase))}
            onChange={(e) => studio.set("purchase", Number(e.target.value))}
          />
          <div className="flex justify-between text-[11px] text-ink-500">
            <span>$0</span>
            <span>{money(sliderMax)}</span>
          </div>
          <p className="mt-3 text-sm text-ink-700" data-lab-gap>
            {gap.kind === "none" ? (
              "No price reaches the target on this resale value."
            ) : gap.kind === "at" ? (
              "This is the most to offer for the target."
            ) : (
              <>
                <span className={`tabular font-bold ${TONE[dealTone(live.deal)].text}`} data-lab-gap-amount>{money(gap.by)} {gap.kind}</span> the most to offer, <span className="tabular font-bold text-ink-950" data-lab-offer>{money(wholeOffer(maxOffer))}</span>
              </>
            )}
            {demo ? <DemoTag className="ml-2 align-middle" /> : labEst ? <EstMark className="ml-2" /> : null}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-accent text-sm" disabled={maxOffer < 0} onClick={() => studio.set("purchase", wholeOffer(maxOffer))} data-use-max-offer>
              Use maximum offer
            </button>
            <button type="button" className="btn-secondary text-sm" aria-expanded={open} aria-controls="studio-assumptions" onClick={() => setOpen((v) => !v)} data-studio-assumptions-toggle>
              {open ? "Hide all assumptions" : "Edit all assumptions"}
            </button>
          </div>
          {opening && "notFor" in opening ? (
            <p className="mt-4 rounded-[12px] border border-ink-200 p-4 text-sm text-ink-700" data-lab-open-not>
              Where to open: {opening.from === "status" ? "the listing says" : "its price history says"} it is {opening.notFor}, so there is no opening offer to suggest.
            </p>
          ) : listing && !demo && !opening ? (
            <p className="mt-4 rounded-[12px] border border-ink-200 p-4 text-sm text-ink-700" data-lab-open-not>
              Where to open: the listing gives no asking price to open from.
            </p>
          ) : (
            <OpenAt advice={openAdvice} look="lab" notes={openNotes} footer={openFooter} />
          )}
          {/* Who listed it, to call about an offer: from the Find deals search, sealed with its market (lib/listing/contact.ts). */}
          {listing?.market && !demo && (listing.market.agent || listing.market.office) && (
            <ListedBy agent={listing.market.agent} office={listing.market.office} look="lab" note="(from your Find deals search)" />
          )}
        </div>

        {/* The design's figures beside the price (2026-12-01, Deal Studio part 2): the resale, the cash, the returns and
            the timeline. The timeline itself is set in its own card under this one ("Time is money"). */}
        <div className="min-w-0 lg:border-l lg:border-ink-200 lg:pl-6">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
            <Figure label={resale.label} value={money(studio.resale)} sub={studio.shown.deal.resaleBasis === "own" ? "The value you entered; these numbers do not move it" : studio.advisor?.changed && studio.advisor.state.resale.basis !== "analysis" ? "Set under Renovation budget; these numbers do not move it" : "What the analysis found; these numbers do not move it"} tag={demo} est={labEst} data="resale" />
            <Figure label="Cash needed" value={money(live.cashNeeded)} sub={x.money?.pay === "partner" ? "Every cost before the sale: your partner's money" : "Every cost before the sale, less the loan"} tag={demo} est={labEst && live.deal.lines?.loan.binding === "resale"} data="cash" />
            <Figure label="Return on project cost" value={pctText(live.roiOnCost)} sub="Profit ÷ total project cost" tag={demo} est={labEst} data="roi-cost" />
            <Figure label="Return on cash" value={pctText(live.roiOnCash, 0)} sub={x.money?.pay === "partner" ? "Your profit ÷ your partner's cash" : "Profit ÷ the cash you put in"} tag={demo} est={labEst} data="roi-cash" />
            <Figure label="Timeline" value={`${x.months} month${x.months === 1 ? "" : "s"}`} sub="To resale: set it below" data="timeline" />
            <Figure label="One more month" value={money(live.oneMoreMonth.cost)} sub="Holding costs and interest" tag={demo} est={labEst && live.deal.lines?.loan.binding === "resale"} data="month-cost" />
          </div>
        </div>
      </div>

      {x.money && (
        <div className="mt-5">
          <NumbersLine money={x.money} whose={moneyWhose(x) ?? "deal"} state={live.deal.lines?.sell.excise.code ?? null} />
        </div>
      )}

      <div id="studio-assumptions" hidden={!open} className="mt-6 border-t border-ink-200 pt-5" data-studio-assumptions>
        <p className="text-sm font-bold text-ink-900">Target & assumptions</p>
        <p className="mt-0.5 text-xs text-ink-500">Changing them moves the costs, the profit and the most to offer. None of them changes the resale value.</p>
        <div className="mt-4">
          {/* The person's current numbers come with the page (MyNumbersProvider): nothing is asked of the server here. */}
          <TakeMine showing={x.money} dealt={studio.analysed?.money} onTake={studio.takeMine} rough={!x.money} />
        </div>
        {x.money ? (
          <div className="mt-4">
            <StudioMoney money={x.money} analysed={studio.moneyBase?.money} from={studio.moneyBase?.from ?? null} house={x.house} target={x.targetProfit} reserve={x.reserve} onMoney={studio.setMoney} onTarget={(n) => studio.set("targetProfit", n)} onReserve={(n) => studio.set("reserve", n)} />
            <p className="mt-4 text-[11px] text-ink-500">Typical values are starting points, not quotes; a lender&apos;s term sheet and an escrow company&apos;s fee sheet always win. An estimate, not advice.</p>
          </div>
        ) : (
          <>
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
          <NumberField id="studio-target" label="Target profit" unit="$" value={x.targetProfit} onChange={(n) => studio.set("targetProfit", n)} hint="The most to offer is solved for this" />
          <NumberField id="studio-rate" label="Loan interest" unit="%" scale={100} value={x.rate} onChange={(n) => studio.set("rate", n)} hint="A year" />
          <NumberField id="studio-ltc" label="Loan-to-cost" unit="%" scale={100} value={x.ltc} onChange={(n) => studio.set("ltc", n)} hint="Of price and renovation" />
          <NumberField id="studio-points" label="Loan points" unit="%" scale={100} value={x.points} onChange={(n) => studio.set("points", n)} hint="Of the loan" />
          <NumberField id="studio-holding" label="Holding costs" unit="$/mo" value={x.monthlyHolding} onChange={(n) => studio.set("monthlyHolding", n)} hint="Taxes, insurance, utilities" />
          <NumberField id="studio-buy" label="Buying costs" unit="%" scale={100} value={x.closingBuyPct} onChange={(n) => studio.set("closingBuyPct", n)} hint="Of the price" />
          <NumberField id="studio-sell" label="Selling costs" unit="%" scale={100} value={x.closingSellPct} onChange={(n) => studio.set("closingSellPct", n)} hint="Of the resale, commissions included" />
          <NumberField id="studio-reserve" label="Reserve on the renovation" unit="%" scale={100} value={x.reserve} onChange={(n) => studio.set("reserve", n)} hint="For what photos cannot show" />
        </div>
        <p className="mt-3 text-[11px] text-ink-500">
          Allowed: interest up to {STUDIO_BOUNDS.rate.max * 100}%, points up to {STUDIO_BOUNDS.points.max * 100}%, selling costs up to {STUDIO_BOUNDS.closingSellPct.max * 100}%; the timeline slider goes from {STUDIO_BOUNDS.months.min} to {STUDIO_BOUNDS.months.max} months.
        </p>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * The design's "Time is money: Set a realistic timeline" (2026-12-01, Deal Studio part 2): the months to resale, the
 * one slider that sets them (the same state the deal is worked on: studio.set("months")), Buy / Renovate / Sell along
 * it, and what one more month does, on its own and on the downside. Nothing new is worked out here.
 */
export function TimelineCard({ studio, report, demo, untested = false }: { studio: Studio; report: Report; demo: boolean; untested?: boolean }) {
  if (!studio.editable || !studio.inputs || !studio.live) return null;
  const x = studio.inputs;
  const live = studio.live;
  const labEst = untested && !demo && studio.shown.deal.resaleChoice !== "mine" && studio.shown.deal.resaleBasis !== "own";
  const rule = report.deal.terms?.monthsRule;
  // Where the months came from, while they are still the rule's (the analysis' own, and the numbers on screen's for
  // that kind of work): the largest single mover of the money, said where the months are set.
  const said = rule && !studio.monthsFollow && x.money && x.months === studio.analysed?.months && x.months === x.money.months[rule.weight] ? monthsRuleWords(rule, x.months, moneyWhose(x), report.deal.terms?.moneyFrom) : null;
  return (
    <section className="scroll-mt-36 rounded-[14px] border border-[#dbe4d3] bg-[#eef3e8] p-5 outline-none sm:p-7" data-timeline-card tabIndex={-1} aria-labelledby="timeline-title">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:items-center">
        <div className="min-w-0">
          <p className="kicker text-ink-500">Time is money</p>
          <h3 id="timeline-title" className="mt-2 text-[24px] font-bold tracking-[-0.04em] text-ink-950 sm:text-[26px]">
            Set a realistic timeline
          </h3>
          <p className="mt-2 max-w-sm text-sm text-ink-700" data-lab-months-note>
            {studio.monthsFollow ? `Follows the plan: your months for ${SCOPE_WORDS[studio.monthsFollow]}. Move it to set your own.` : "Holding costs and loan interest change with your timeline."}
          </p>
          {said && (
            <p className="mt-1.5 max-w-sm text-[11px] leading-snug text-ink-500" data-lab-months-rule data-months-whose={said.theirs ? "mine" : "guess"}>
              {said.text}
            </p>
          )}
        </div>
        <div className="min-w-0">
          <label htmlFor="studio-months" className="flex items-baseline gap-3 text-ink-950">
            <span className="tabular text-[52px] font-bold leading-none tracking-[-0.05em]" data-lab-months>
              {x.months}
            </span>
            <span className="text-sm font-semibold leading-tight text-ink-700">
              month{x.months === 1 ? "" : "s"}
              <br />
              to resale
            </span>
          </label>
          <input
            type="range"
            id="studio-months"
            className="mt-3 w-full accent-[#e8572c]"
            min={STUDIO_BOUNDS.months.min}
            max={STUDIO_BOUNDS.months.max}
            step={1}
            aria-valuetext={`${x.months} month${x.months === 1 ? "" : "s"}`}
            value={x.months}
            onChange={(e) => studio.set("months", Number(e.target.value))}
          />
          <div className="flex justify-between text-[11px] text-ink-500">
            <span>
              {STUDIO_BOUNDS.months.min} month{STUDIO_BOUNDS.months.min === 1 ? "" : "s"}
            </span>
            <span>{STUDIO_BOUNDS.months.max} months</span>
          </div>
          <div className="mt-3 grid grid-cols-3 border-t border-[#d3dccb] pt-3 text-sm text-ink-700" aria-hidden>
            <span>Buy</span>
            <span className="text-center">Renovate</span>
            <span className="text-right">Sell</span>
          </div>
          <p className="mt-3 text-sm text-ink-700" data-lab-month>
            One more month costs <span className="tabular font-bold text-ink-950">{money(live.oneMoreMonth.cost)}</span> and leaves {money(live.oneMoreMonth.profit)}. With the downside on top (resale 10% lower, the work 20% higher):{" "}
            <span className={`tabular font-bold ${lossText(live.downsideWithMonth)}`}>{money(live.downsideWithMonth)}</span>.
            {demo ? <DemoTag className="ml-2 align-middle" /> : labEst ? <EstMark className="ml-2" /> : null}
          </p>
        </div>
      </div>
    </section>
  );
}

/** The purchase price field: typed freely, read as dollars; a note when the price used is not what is typed. */
function PriceInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const used = Math.round(value).toLocaleString("en-US");
  const typed = draft === null ? null : readTyped(draft);
  const differs = draft !== null && (typed === null || Math.abs(typed - value) > 0.005);
  return (
    <>
      <div className="studio-field mt-3 flex items-center rounded-[10px] border border-[#dde0dc] bg-white">
        <span className="pl-3 text-sm text-ink-500">$</span>
        <input
          id="studio-purchase"
          inputMode="numeric"
          aria-describedby={differs ? "studio-purchase-used" : undefined}
          className="w-full min-w-0 bg-transparent px-3 py-2.5 text-[18px] font-bold text-ink-950 tabular"
          value={draft ?? used}
          // As NumberField: no reformat on focus, so typing over the selected price replaces it.
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = readTyped(e.target.value);
            if (n !== null) onChange(n);
          }}
        />
      </div>
      {differs && (
        <p id="studio-purchase-used" className="mt-1 text-[11px] font-semibold text-thin" data-field-used>
          {typed === null ? "Not read as a number: using" : "Using"} ${used}
        </p>
      )}
    </>
  );
}

/**
 * Save the scenario of a saved deal (one per deal: it replaces the one kept before; the analysis' own numbers remove
 * it). The server works the numbers out again before keeping them. `kept`: the inputs the deal holds now (its saved
 * scenario, or null for the analysis' own), so the bar can say plainly when the screen shows changes not yet saved.
 */
export function SaveScenarioButton({
  dealId,
  studio,
  kept,
  onHeld,
}: {
  dealId: string;
  studio: Studio;
  kept: OpenScenario | null;
  /** Told what the deal holds once a save went through (the result's three steps tick by it). */
  onHeld?: (now: { dealId: string; held: OpenScenario | null }) => void;
}) {
  const [state, setState] = useState<{ status: "idle" | "saving" | "error"; message?: string }>({ status: "idle" });
  const [held, setHeld] = useState<OpenScenario | null>(kept);
  if (!studio.editable || !studio.inputs || !studio.analysed) return null;
  const current: OpenScenario = { inputs: studio.inputs, advisor: studio.advisor ? studio.advisor.state : null };
  const unsaved = !studio.holds(held);
  async function onSave() {
    setState({ status: "saving" });
    try {
      const result = await saveScenario(dealId, studio.toSave());
      if (result.ok) {
        setHeld(result.kept ? current : null);
        onHeld?.({ dealId, held: result.kept ? current : null });
        setState({ status: "idle" });
      } else setState({ status: "error", message: result.error });
    } catch {
      setState({ status: "error", message: "Could not save just now. Try again." });
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className={`text-sm ${unsaved ? "font-semibold text-thin" : "text-ink-700"}`} data-scenario-state={unsaved ? "unsaved" : "saved"}>
        {unsaved ? "Changes since saving" : held ? "Scenario saved with the deal." : "The deal holds the analysis' numbers: no scenario kept."}
      </span>
      <button type="button" onClick={onSave} disabled={state.status === "saving" || !unsaved} className="btn-accent text-sm" data-save-scenario>
        <Icon name="bookmark" className="h-4 w-4" />
        {state.status === "saving" ? "Saving…" : "Save this scenario"}
      </button>
      {state.status === "error" && <span className="text-sm text-bad">{state.message}</span>}
    </div>
  );
}
