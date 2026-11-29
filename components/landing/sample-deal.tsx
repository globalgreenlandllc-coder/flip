"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { DEFAULT_DEAL_TERMS } from "@/lib/engine/defaults";
import { liveNumbers, type StudioInputs } from "@/lib/engine/studio";
import type { DealResult } from "@/lib/engine/types";
import { Icon } from "@/components/ui/icon";

/*
 * The landing page's sample deal ("SAMPLE DATA · Illustrative scenario"): one made-up house, three sample renovation
 * levels, a price slider and a crew-cost toggle. Only the inputs below are hand-picked; every number shown is worked
 * out by the function a result's own screen uses (lib/engine/studio.ts liveNumbers, on lib/engine/deal.ts) with the
 * default terms: the most to offer, the cash, the profit, the downside (resale −10%, renovation +20%) and what one
 * more month of holding and loan costs does to it. Nothing is worked out a second way here.
 *
 * It reads the way a result reads (2026-11-29): For sale at → Offer up to → Put in → Sells for about → You make
 * about, and the profit wears one of three colours with its words: good (it makes the target), thin (a profit under
 * the target), bad (a loss), told apart by the engine's own comparisons (deal.ts: profit >= target, profit > 0). The
 * band under the line says the engine's own verdict in plain words, so a profit that makes the target but fails the
 * downside test is never dressed as a plain yes.
 *
 * It is a sample: nothing here is a real house. A result on a real house never says "the numbers work": on real sold
 * prices it is marked UNTESTED and says CHECK FIRST (lib/engine/gate.ts), and the panel says so beside its verdict.
 */

interface Strategy {
  id: "cosmetic" | "ready" | "premium";
  name: string;
  /** The sample's work, before RenoFlip's reserve for what photos cannot show. */
  rehab: number;
  /** The sample's resale value after that work. */
  arv: number;
  /** The sample's hold, purchase to sale. */
  months: number;
}

const STRATEGIES: Strategy[] = [
  { id: "cosmetic", name: "Cosmetic", rehab: 35_000, arv: 595_000, months: 3 },
  { id: "ready", name: "Market-ready", rehab: 58_000, arv: 635_000, months: 5 },
  { id: "premium", name: "Premium", rehab: 97_000, arv: 655_000, months: 7 },
];
/** The sample's asking price, and where the slider starts: with RenoFlip's default terms, the market-ready sample's downside is just positive here. */
const ASKING = 410_000;
const MIN = 350_000;
const MAX = 500_000;
const CREW = 0.85;

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${n < 0 ? "−" : ""}${money(n)}`;
const short = (n: number) => `${n < 0 ? "−" : ""}$${(Math.abs(n) / 1000).toFixed(1)}k`;

interface Scenario {
  strategy: Strategy;
  /** The profit the most-to-offer is solved for. */
  target: number;
  deal: DealResult;
  /** The work as entered, and the reserve RenoFlip adds to it. */
  rehab: number;
  reserve: number;
  /** The cash the project needs from the buyer: every cost paid before the sale, less what the lender funds. */
  cash: number;
  /** Buying, loan, holding and selling costs together. */
  otherCosts: number;
  /** Profit with resale 10% lower and the work (with its reserve) 20% higher: the report's stress test. */
  downside: number;
  /** What one more month of holding and loan interest costs in that downside, and what is left after it. */
  monthCost: number;
  downsideLater: number;
}

const T = DEFAULT_DEAL_TERMS;

/** The sample at a price, a renovation level and a crew: every figure from the result screen's own function (liveNumbers). */
function scenario(price: number, strategy: Strategy, crew: boolean): Scenario {
  const rehab = Math.round(strategy.rehab * (crew ? CREW : 1));
  const inputs: StudioInputs = {
    purchase: price,
    months: strategy.months,
    targetProfit: T.targetProfit,
    rate: T.financing.rate,
    ltc: T.financing.ltc,
    points: T.financing.points,
    monthlyHolding: T.monthlyHolding,
    closingBuyPct: T.closingBuyPct,
    closingSellPct: T.closingSellPct,
    reserve: T.hiddenRiskReserve,
  };
  const live = liveNumbers(rehab, strategy.arv, inputs, ASKING);
  const { deal } = live;
  // The engine's worst case is that corner of its stress test: resale −10%, the work +20%.
  const downside = deal.worstCaseProfit;
  const downsideLater = live.downsideWithMonth;
  const otherCosts = deal.holdingCost + deal.financingCost + deal.closingBuy + deal.closingSell;
  return { strategy, target: inputs.targetProfit, deal, rehab, reserve: deal.rehabWithReserve - rehab, cash: live.cashNeeded, otherCosts, downside, monthCost: downside - downsideLater, downsideLater };
}

interface Sample {
  price: number;
  setPrice: (n: number) => void;
  plan: Strategy["id"];
  setPlan: (id: Strategy["id"]) => void;
  crew: boolean;
  setCrew: (on: boolean) => void;
  /** Everything back to where the sample starts: the asking price, the market-ready level, no crew discount. */
  reset: () => void;
}

const SampleContext = createContext<Sample | null>(null);

function useSample(): Sample {
  const s = useContext(SampleContext);
  if (!s) throw new Error("the sample deal is used outside its provider");
  return s;
}

/** Holds the sample's choices, so the panel at the top and the strategies further down move together. */
export function SampleDealProvider({ children }: { children: React.ReactNode }) {
  const [price, setPrice] = useState(ASKING);
  const [plan, setPlan] = useState<Strategy["id"]>("ready");
  const [crew, setCrew] = useState(false);
  const reset = () => {
    setPrice(ASKING);
    setPlan("ready");
    setCrew(false);
  };
  return <SampleContext.Provider value={{ price, setPrice, plan, setPlan, crew, setCrew, reset }}>{children}</SampleContext.Provider>;
}

/** good: the profit makes the target. thin: a profit under it. bad: a loss. (The colours are app/globals.css's --good, --thin, --bad.) */
type Tone = "good" | "thin" | "bad";
const TEXT: Record<Tone, string> = { good: "text-[var(--good)]", thin: "text-[var(--thin)]", bad: "text-[var(--bad)]" };
const SOFT: Record<Tone, string> = { good: "bg-[var(--good-soft)]", thin: "bg-[var(--thin-soft)]", bad: "bg-[var(--bad-soft)]" };
const FILL: Record<Tone, string> = { good: "bg-[var(--good)]", thin: "bg-[var(--thin)]", bad: "bg-[var(--bad)]" };
/** The words that go with the colour, so the colour is never the only thing that says it (a result's own words). */
const PROFIT_WORD: Record<Tone, string> = { good: "Makes the target", thin: "Under the target", bad: "Loses money" };

/** The engine's own comparisons (lib/engine/deal.ts evaluateDeal): the target is made at `profit >= target`, a profit is `profit > 0`. */
const profitTone = (profit: number, target: number): Tone => (profit >= target ? "good" : profit > 0 ? "thin" : "bad");

/** The engine's verdict on the sample at this price, in plain words (lib/engine/deal.ts decides it; this only says it). */
function plainVerdict(s: Scenario): { tone: Tone; title: string; detail: string } {
  const { deal, target } = s;
  const offer = deal.maxAllowableOffer > 0 ? `Offer ${money(deal.maxAllowableOffer)} or less to make it.` : "No price makes it.";
  if (deal.verdict === "GO") return { tone: "good", title: "The numbers work at this price.", detail: `It makes ${money(deal.profit - target)} more than the ${money(target)} target, and still makes money if the house sells for 10% less and the work costs 20% more.` };
  if (deal.profit >= target) return { tone: "thin", title: "It makes the target, but not if things go wrong.", detail: `If the house sells for 10% less and the work costs 20% more, it ${s.downside < 0 ? `loses ${money(s.downside)}` : "makes nothing"}.` };
  if (deal.profit > 0) return { tone: "thin", title: "It makes money, but less than the target.", detail: `${money(target - deal.profit)} short of ${money(target)}. ${offer}` };
  return { tone: "bad", title: "It loses money at this price.", detail: `A loss of ${money(deal.profit)} after every cost. ${offer}` };
}

/** One step of the line. On a phone the steps stack, label left and number right; from a laptop up they stand side by side. */
function Step({ hook, label, note, last = false, children }: { hook: string; label: string; note: React.ReactNode; last?: boolean; children: React.ReactNode }) {
  return (
    <div className={`relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-3.5 lg:block lg:py-0 lg:pr-5 ${last ? "" : "border-b border-[#edf0f4] lg:border-b-0"}`} data-sample-metric={hook}>
      <span className="col-start-1 row-start-1 block text-[13px] font-semibold uppercase tracking-[0.08em] text-[#5d6574]">{label}</span>
      <div className="col-start-2 row-span-2 row-start-1 self-center text-right lg:mt-2 lg:text-left">{children}</div>
      <small className="col-start-1 row-start-2 mt-0.5 block text-xs leading-snug text-[#6a7280] lg:mt-1.5">{note}</small>
      {!last && <Icon name="arrow" className="absolute -right-1 top-8 hidden h-4 w-4 text-[#a9b0bb] lg:block" />}
    </div>
  );
}

const BIG = "tabular block text-[24px] font-semibold leading-tight tracking-[-0.045em] lg:text-[clamp(26px,2.5vw,36px)]";

/**
 * The sample panel: the five-step line, the plain verdict, where the sale price goes, the price slider and the
 * renovation level, the stress test. `realSales`: whether this deployment has real sold prices connected, for the line
 * that says how a real house's result differs from the sample's.
 */
export function SampleDealPanel({ cta, realSales }: { cta: { href: string; label: string }; realSales: boolean }) {
  const { price, setPrice, plan, setPlan, crew, reset } = useSample();
  const s = scenario(price, STRATEGIES.find((x) => x.id === plan) ?? STRATEGIES[1], crew);
  const { deal, target } = s;
  const tone = profitTone(deal.profit, target);
  const verdict = plainVerdict(s);
  const mao = deal.maxAllowableOffer;
  const gap = mao - price;
  const limitAt = Math.max(0, Math.min(100, ((mao - MIN) / (MAX - MIN)) * 100));
  // Where the sale price goes: the three costs and what is left, as shares of the sale price (of the costs, when they are more).
  const whole = Math.max(deal.arv, deal.totalCost);
  const share = (n: number) => `${Math.max(0, (n / whole) * 100)}%`;
  const insight =
    s.downside <= 0
      ? { title: "The downside loses money.", detail: `With resale 10% lower and the work 20% higher, the sample loses ${money(s.downside)}.` }
      : s.downsideLater <= 0
        ? { title: "One extra month could erase the downside cushion.", detail: `Resale −10% and renovation +20% leave ${money(s.downside)}. One more month adds ${money(s.monthCost)} in holding and loan costs, leaving ${signed(s.downsideLater)}.` }
        : { title: "The downside holds, even a month late.", detail: `Resale −10% and renovation +20% leave ${money(s.downside)}. One more month adds ${money(s.monthCost)} in holding and loan costs, leaving ${signed(s.downsideLater)}.` };
  return (
    <section id="deal" className="scroll-mt-6 overflow-hidden rounded-[18px] border border-[#e0e4e9] bg-white text-left shadow-[0_16px_45px_#25344b0a]" aria-label="A sample deal" data-sample-deal>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-[#edf0f4] px-5 py-4 text-sm sm:px-6">
        <div className="flex items-center gap-3">
          <span className="h-[7px] w-[7px] rounded-full bg-orange" aria-hidden />
          <strong className="font-bold">A sample house</strong>
          <span className="text-xs text-[#626a77]">Illustrative scenario</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-[4px] border border-[#dfdce7] bg-[#f5f3f8] px-2 py-1 text-xs font-bold tracking-[0.05em] text-[#5f5871]" data-sample-tag>
            SAMPLE DATA
          </span>
          <span className="hidden text-xs text-[#626a77] sm:inline">What a result tells you, before you commit</span>
        </div>
      </div>

      {/* The line a result reads by. */}
      <div className="grid grid-cols-1 px-5 pt-2 sm:px-6 lg:grid-cols-5 lg:gap-x-5 lg:pb-1 lg:pt-6" data-sample-line>
        <Step hook="asking" label="For sale at" note="The sample's asking price">
          <strong className={`${BIG} text-[#141820]`}>{money(ASKING)}</strong>
        </Step>
        <Step hook="max" label="Offer up to" note={mao < 0 ? `No price makes a ${money(target)} profit` : `The most that still leaves a ${money(target)} profit`}>
          <strong className={`${BIG} text-[#141820]`}>{mao < 0 ? "None" : money(mao)}</strong>
        </Step>
        <Step
          hook="putin"
          label="Put in"
          note={
            <>
              Renovation <span data-sample-renovation>{money(s.rehab)}</span> + {money(s.reserve)} reserve for what photos cannot show
            </>
          }
        >
          <strong className={`${BIG} text-[#141820]`}>{money(deal.rehabWithReserve)}</strong>
        </Step>
        <Step hook="resale" label="Sells for about" note={`After the work · ${s.strategy.months}-month hold`}>
          <strong className={`${BIG} text-[#141820]`} data-sample-arv>
            {money(deal.arv)}
          </strong>
        </Step>
        <Step hook="profit" label="You make about" note={`${price === ASKING ? "At the asking price" : `At your price of ${money(price)}`}, after every cost, before tax`} last>
          <strong className={`${BIG} motion-safe:transition-colors motion-safe:duration-200 ${TEXT[tone]}`} data-tone={tone}>
            {signed(deal.profit)}
          </strong>
          <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold motion-safe:transition-colors motion-safe:duration-200 ${SOFT[tone]} ${TEXT[tone]}`} data-sample-profit-word>
            {PROFIT_WORD[tone]}
          </span>
        </Step>
      </div>

      {/* The engine's verdict, in plain words. */}
      <div className={`mx-5 mt-4 flex gap-3 rounded-[12px] px-4 py-3.5 text-sm motion-safe:transition-colors motion-safe:duration-200 sm:mx-6 lg:mt-6 ${SOFT[verdict.tone]}`} role="status" data-sample-verdict={verdict.tone}>
        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white ${FILL[verdict.tone]}`} aria-hidden>
          <Icon name={verdict.tone === "good" ? "check" : verdict.tone === "thin" ? "alert" : "close"} className="h-3.5 w-3.5" strokeWidth={2.4} />
        </span>
        <p className="min-w-0 text-[#2a303b]">
          <strong className={`font-bold ${TEXT[verdict.tone]}`}>{verdict.title}</strong> {verdict.detail}
        </p>
      </div>
      {/* Beside the sample's verdict: what a real house's result says instead. A result never says "the numbers work". */}
      <p className="mx-5 mt-2 px-1 text-xs leading-relaxed text-[#626a77] sm:mx-6" data-sample-real>
        {realSales
          ? "That is this sample's made-up arithmetic. A result on a real house puts the deal in the same line, but built on real sold prices it is marked UNTESTED and says CHECK FIRST, never “the numbers work”: the estimate behind it has not been accuracy-tested yet."
          : "That is this sample's made-up arithmetic. A result on a real house puts the deal in the same line; on this site its resale numbers rest on demo sales, and it is marked DEMO."}
      </p>

      {/* Where the sale price goes. */}
      <div className="mx-5 mt-5 sm:mx-6" data-sample-bar>
        <div className="flex items-baseline justify-between gap-3 text-xs text-[#5d6574]">
          <span className="font-semibold uppercase tracking-[0.08em]">Where the sale price goes</span>
          <span className="tabular">{money(deal.arv)} sale</span>
        </div>
        <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-[#eceff3]" aria-hidden>
          <span className="h-full bg-[#2a3441] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(price) }} />
          <span className="h-full bg-[#6b7686] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(deal.rehabWithReserve) }} />
          <span className="h-full bg-[#b3bac5] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(s.otherCosts) }} />
          {deal.profit > 0 && <span className={`h-full motion-safe:transition-[width] motion-safe:duration-300 ${FILL[tone]}`} style={{ width: share(deal.profit) }} />}
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[#4d5868]">
          {(
            [
              ["bg-[#2a3441]", "The house", money(price)],
              ["bg-[#6b7686]", "The work", money(deal.rehabWithReserve)],
              ["bg-[#b3bac5]", "Buying, loan, holding and selling costs", money(s.otherCosts)],
            ] as const
          ).map(([dot, name, value]) => (
            <li key={name} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
              {name} <span className="tabular font-semibold text-[#141820]">{value}</span>
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${FILL[tone]}`} aria-hidden />
            {deal.profit > 0 ? "Left for you" : "Short by"} <span className={`tabular font-semibold ${TEXT[tone]}`}>{money(deal.profit)}</span>
          </li>
          <li className="flex items-center gap-1.5 text-[#626a77]">
            Your own cash in all, with the sample&apos;s loan: <span className="tabular font-semibold text-[#141820]" data-sample-cash>{money(s.cash)}</span>
          </li>
        </ul>
      </div>

      {/* Try it: the price, and how much renovation. */}
      <div className="mx-5 mt-6 grid grid-cols-1 gap-7 border-t border-[#edf0f4] py-5 sm:mx-6 lg:grid-cols-[1.25fr_1fr] lg:gap-10">
        <div>
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <label htmlFor="sample-price" className="font-semibold">
              What would you pay? <span className="tabular ml-1 text-[#141820]" data-sample-your-price>{money(price)}</span>
            </label>
            {/* The whole sample: the price, the renovation level and the crew discount. */}
            <button type="button" onClick={reset} className="text-xs text-[#5d6574] underline underline-offset-4">
              Reset sample
            </button>
          </div>
          <div className="relative mt-4 flex h-[22px] items-center">
            {/* The slider says its price; the verdict is said once, by the band above (a live region). */}
            <input id="sample-price" type="range" min={MIN} max={MAX} step={1_000} value={price} onChange={(e) => setPrice(Number(e.target.value))} className="relative z-10 w-full cursor-ew-resize" aria-valuetext={money(price)} data-sample-price />
            <span className="pointer-events-none absolute top-0.5 h-5 border-l border-dashed border-[#282e39]" style={{ left: `${limitAt}%` }} aria-hidden />
          </div>
          <div className="mt-1.5 flex justify-between gap-2 text-xs text-[#6a7280]">
            <span>{money(MIN)}</span>
            <span className={`text-center font-semibold motion-safe:transition-colors motion-safe:duration-200 ${gap >= 0 ? TEXT.good : TEXT[tone]}`} data-sample-gap>
              {gap >= 0 ? `${money(gap)} below the most you can offer` : `${money(gap)} above the most you can offer`}
            </span>
            <span>{money(MAX)}</span>
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold">How much renovation?</p>
          <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="The sample's renovation level">
            {STRATEGIES.map((st) => {
              const on = st.id === plan;
              return (
                <button key={st.id} type="button" aria-pressed={on} onClick={() => setPlan(st.id)} className={`min-w-0 rounded-[9px] border px-1 py-2 text-center motion-safe:transition-colors sm:px-2 ${on ? "border-[#141820] bg-[#141820] text-white" : "border-[#d5dae1] bg-white text-[#2a303b] hover:border-[#141820]"}`} data-sample-level={st.id}>
                  <span className="block text-[12px] font-bold leading-tight sm:text-[13px]">{st.name}</span>
                  <span className={`tabular block text-xs ${on ? "text-[#cfd5dd]" : "text-[#626a77]"}`}>{short(Math.round(st.rehab * (crew ? CREW : 1)))}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#626a77]">More work costs more, takes longer and sells for more. Whether it leaves more is the question.</p>
        </div>
      </div>

      {/* The stress test: the bad case, and one more month on top of it. */}
      <div className="grid grid-cols-1 gap-x-8 gap-y-3 border-t border-[#e8e3dc] bg-[#f6f4f0] px-5 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-6">
        <div className="flex gap-3" data-sample-month>
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#8b8f98] text-xs font-bold text-[#4d5360]" aria-hidden>
            !
          </span>
          <div className="min-w-0">
            <strong className="font-semibold">{insight.title}</strong>
            <p className="mt-0.5 text-[#565e6b]">{insight.detail}</p>
          </div>
        </div>
        <div className="flex items-baseline gap-2.5 pl-8 sm:block sm:pl-0 sm:text-right">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5d6574]">If things go wrong</span>
          <strong className={`tabular block text-[22px] font-semibold leading-tight tracking-tight motion-safe:transition-colors ${s.downside <= 0 ? TEXT.bad : "text-[#141820]"}`} data-sample-downside>
            {signed(s.downside)}
          </strong>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0f4] px-5 py-3.5 text-xs text-[#626a77] sm:px-6">
        <span>Sample inputs, worked out by RenoFlip&apos;s own engine: no real listing or market data. The verdict describes these sample numbers only; it does not check a house.</span>
        <Link href={cta.href} className="font-bold text-[#141820] underline-offset-4 hover:underline">
          {cta.label}
        </Link>
      </div>
    </section>
  );
}

/** "More renovation. Or more return?": the three sample strategies and the crew toggle, moving the panel above. */
export function StrategyChooser() {
  const { price, plan, setPlan, crew, setCrew } = useSample();
  const all = STRATEGIES.map((st) => scenario(price, st, crew));
  const best = all.reduce((a, b) => (a.deal.profit > b.deal.profit ? a : b));
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16" data-strategies>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#b9411d]">Which work pays for itself</p>
        <h2 className="mt-4 text-[36px] font-semibold leading-[1.08] tracking-[-0.055em] text-[#141820] sm:text-[52px]">
          More renovation.
          <br />
          <span className="text-[#7a818d]">Or more return?</span>
        </h2>
        <p className="mt-5 max-w-md leading-relaxed text-[#596170]">The best-looking plan is not always the one that leaves the most. RenoFlip prices each level of work, estimates what it adds to the sale, and shows which one that estimate says leaves you more.</p>
        <button type="button" aria-pressed={crew} onClick={() => setCrew(!crew)} className="mt-6 inline-flex items-center gap-3 text-sm font-semibold text-[#141820]" data-sample-crew>
          <span className={`relative h-5 w-9 rounded-full motion-safe:transition-colors ${crew ? "bg-orange" : "bg-[#7f8794]"}`} aria-hidden>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow motion-safe:transition-all ${crew ? "left-[18px]" : "left-0.5"}`} />
          </span>
          Try sample crew costs −15%
        </button>
        <p className="mt-2 text-xs text-[#626a77]">Same scope, lower cost. The resale value stays the same.</p>
      </div>
      <div>
        <div className="flex justify-between gap-4 border-b border-[#dfe3e8] pb-3 text-[11px] font-bold uppercase tracking-[0.12em] text-[#626a77]">
          <span>Choose a sample strategy</span>
          <span className="normal-case tracking-normal">The sample above moves with it</span>
        </div>
        <div className="divide-y divide-[#e6e9ee]">
          {all.map((x) => {
            const on = x.strategy.id === plan;
            const tone = profitTone(x.deal.profit, x.target);
            return (
              <button
                key={x.strategy.id}
                type="button"
                aria-pressed={on}
                onClick={() => setPlan(x.strategy.id)}
                className={`relative grid w-full grid-cols-[1.4fr_1fr_1fr] items-center gap-3 px-1 py-5 text-left ${on ? "" : "hover:bg-white/60"}`}
                data-sample-plan={x.strategy.id}
              >
                <span className="min-w-0">
                  <strong className="flex items-center gap-2 text-[17px] font-bold text-[#141820]">
                    {on && <span className="h-1.5 w-1.5 rounded-full bg-orange" aria-hidden />}
                    {x.strategy.name}
                  </strong>
                  <small className="text-xs text-[#626a77]">
                    {x.strategy.months} months · {x.strategy.id === best.strategy.id ? "Leaves the most in this sample" : "Compare the trade-off"}
                  </small>
                </span>
                <span>
                  <small className="block text-xs text-[#626a77]">Put in</small>
                  <strong className="tabular text-lg font-semibold">{short(x.deal.rehabWithReserve)}</strong>
                </span>
                <span>
                  <small className="block text-xs text-[#626a77]">You make about</small>
                  <strong className={`tabular text-lg font-semibold ${TEXT[tone]}`}>
                    {short(x.deal.profit)}
                    {x.deal.profit <= 0 && <small className="ml-1 text-xs font-semibold">loss</small>}
                  </strong>
                </span>
                <i className="absolute inset-x-1 bottom-0 h-[3px] overflow-hidden rounded-full bg-[#eceff3]" aria-hidden>
                  <b className={`block h-full motion-safe:transition-[width] motion-safe:duration-300 ${on ? FILL[tone] : "bg-[#a9b0bb]"}`} style={{ width: `${Math.max(2, Math.min(100, (x.deal.profit / Math.max(1, best.deal.profit)) * 100))}%` }} />
                </i>
              </button>
            );
          })}
        </div>
        <p className="mt-4 text-xs leading-relaxed text-[#626a77]">A sample: each strategy changes the sample&apos;s work, resale value and hold together, and the crew discount is illustrative. On a real result, Deal Studio compares approaches like these on your house, lets you change each line and type your own crew&apos;s discount. There the costs are placeholder contractor rates for the Seattle area, not quotes, and what a level of work adds to the sale comes from placeholder rates too: an estimate, marked ESTIMATE.</p>
      </div>
    </div>
  );
}
