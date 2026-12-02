"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { wholeOffer } from "@/lib/engine/deal";
import { dealSentences, dealStanding, meetsTarget, offerGap, toneOf, toneWords, type Standing, type ToneInput } from "@/lib/engine/deal-line";
import { DEFAULT_DEAL_TERMS } from "@/lib/engine/defaults";
import { TYPICAL_FOR_EVERYONE, TYPICAL_MONEY, termsFromMoney } from "@/lib/engine/money";
import { dealInputs, liveNumbers, type StudioInputs } from "@/lib/engine/studio";
import { costsAt } from "@/lib/engine/deal";
import type { Condition, DealResult } from "@/lib/engine/types";
import { RESEARCHED_LIST, rehabLaborFor } from "@/lib/engine/prices";
import { Icon } from "@/components/ui/icon";
import { COSTS_IN_GENERAL } from "@/lib/pricing/words";
import { StandingChip, TONE, ToneChip } from "@/components/ui/tone";
import { Roll } from "./roll";

/*
 * The landing page's sample deal ("SAMPLE DATA · Illustrative scenario"): one made-up house, three sample renovation
 * levels, a price slider and a crew-cost toggle. Only the inputs below are hand-picked. Everything shown is worked out
 * and worded by what a result's own screen uses, so the sample cannot say a thing a result would not:
 *
 *   - the figures: lib/engine/studio.ts liveNumbers, on lib/engine/deal.ts, with the terms a person who has saved
 *     no numbers of their own gets: the typical lender, closing and holding numbers, line by line
 *     (lib/engine/money.ts TYPICAL_MONEY), for a house in Washington;
 *   - the offer: lib/engine/deal.ts wholeOffer (whole dollars, rounded down), and how the price stands against it:
 *     lib/engine/deal-line.ts offerGap;
 *   - where the deal stands, its colour and its words: lib/engine/deal-line.ts dealStanding, toneOf, toneWords, with
 *     the result's own chips (components/ui/tone.tsx). Green only where the target is made and the downside still
 *     leaves a profit; amber for a profit short of either; red for none;
 *   - the sentence under the line: lib/engine/deal-line.ts dealSentences, the one a result says.
 *
 * It reads the way a result read until 2026-12-01: For sale at → Offer up to → Put in → Sells for about → You make about
 * (a result now gives the most to offer a box of its own under its line: components/report/deal-line.tsx). As there,
 * the first step is "Your price" once the price has left the asking price, and a figure is signed and worded by the
 * dollars it rounds to.
 *
 * It is a sample: nothing here is a real house. A result on a real house carries what the sample cannot: on real sold
 * prices it says it is an estimate and how solid its own comparable sales are, and where they are weak its verdict says
 * CHECK THE COMPS in place of a GO (lib/engine/gate.ts). The panel says so under its sentence.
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
/** The sample's asking price, and where the slider starts: with the typical numbers, the market-ready sample's downside is just positive here. */
const ASKING = 410_000;
const MIN = 350_000;
const MAX = 500_000;
/**
 * The sample's crew: 15% off the LABOR share of its work, never the materials, as on a real result (2026-11-30). The
 * share is the price list's for that kind of repair on a typical 1,800 sq ft, 2-bathroom house (lib/engine/prices.ts
 * rehabLaborFor): Cosmetic a light repair, Market-ready a medium one, Premium a heavy one.
 */
const CREW_OFF = 0.15;
const LABOR = rehabLaborFor(RESEARCHED_LIST, { sqft: 1_800, baths: 2 });
const LEVEL: Record<Strategy["id"], Condition> = { cosmetic: "average", ready: "dated", premium: "distressed" };
const laborOf = (id: Strategy["id"]) => LABOR[LEVEL[id]];
/** The sample's work, with the crew's labor 15% cheaper when the toggle is on. */
const workOf = (st: Strategy, crew: boolean) => Math.round(st.rehab * (crew ? 1 - CREW_OFF * laborOf(st.id) : 1));

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
/**
 * The dollars a figure rounds to. A figure is signed, and worded ("loses", "Short by"), by these, as the live line does
 * (lib/engine/deal-line.ts usd): a loss of forty cents is "$0" and "nothing", never "−$0" or "loses $0".
 */
const dollars = (n: number) => Math.round(n);
const signed = (n: number) => `${dollars(n) < 0 ? "−" : ""}${money(n)}`;
/** In thousands, one decimal: signed only when what is shown is not zero. */
const short = (n: number) => {
  const k = (Math.abs(n) / 1000).toFixed(1);
  return `${n < 0 && Number(k) !== 0 ? "−" : ""}$${k}k`;
};

interface Scenario {
  strategy: Strategy;
  /** The profit the most-to-offer is solved for. */
  target: number;
  deal: DealResult;
  /** Where the deal stands, by the result's own rule (dealStanding). */
  standing: Standing;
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
  /** The three cases of the landing's explorer (base, downside, downside a month late), from the engine's own costs. */
  cases: SampleCase[];
}

/**
 * One case of the landing's financial explorer ("See the upside. Make room for the downside."): what the sample leaves
 * in it and where the sale price goes, from the engine's own functions, never typed. The base case is the deal itself;
 * the downside is the engine's stress corner (resale 10% lower, the work with its reserve 20% higher, the loan as sized on
 * the expected numbers: lib/engine/studio.ts liveNumbers); "Downside +1 month" is that downside held one month longer (the
 * engine's downsideWithMonth). `carry`: what one more month of holding and loan interest costs in that case.
 */
export interface SampleCase {
  id: "base" | "downside" | "later";
  name: string;
  profit: number;
  resale: number;
  purchase: number;
  work: number;
  /** Buying, loan, holding and selling costs (and any partner's share): what the sale price pays besides the house and the work. */
  other: number;
  months: number;
  carry: number;
}

const T = DEFAULT_DEAL_TERMS;

/** The deal's figures as the standing reads them (as components/report/deal-line.tsx hands them over). */
const toneInput = (deal: DealResult): ToneInput => ({ profit: deal.profit, targetProfit: deal.targetProfit, purchasePrice: deal.purchasePrice, maxAllowableOffer: deal.maxAllowableOffer, worstCaseProfit: deal.worstCaseProfit });

/** The sample at a price, a renovation level and a crew: every figure from the result screen's own function (liveNumbers). */
function scenario(price: number, strategy: Strategy, crew: boolean): Scenario {
  const rehab = workOf(strategy, crew);
  // What a person with no numbers of their own gets (lib/numbers/terms.ts): the typical ones, itemised, or the six
  // rough numbers when that switch is off. The hold is the sample's own for its level of work.
  // Analysed today: the excise table is the one a sale closing so many months from now would meet.
  const typical = TYPICAL_FOR_EVERYONE ? termsFromMoney(TYPICAL_MONEY, { months: strategy.months, house: { washington: true, asOf: new Date().toISOString().slice(0, 10) }, from: "typical" }) : null;
  const terms = typical ?? T;
  const inputs: StudioInputs = {
    purchase: price,
    months: strategy.months,
    targetProfit: terms.targetProfit,
    rate: terms.financing.rate,
    ltc: terms.financing.ltc,
    points: terms.financing.points,
    monthlyHolding: terms.monthlyHolding,
    closingBuyPct: terms.closingBuyPct,
    closingSellPct: terms.closingSellPct,
    reserve: terms.hiddenRiskReserve,
    ...(typical ? { money: typical.money, house: typical.house } : {}),
  };
  const live = liveNumbers(rehab, strategy.arv, inputs, ASKING);
  const { deal } = live;
  // The engine's worst case is that corner of its stress test: resale −10%, the work +20%.
  const downside = deal.worstCaseProfit;
  const downsideLater = live.downsideWithMonth;
  const otherCosts = deal.holdingCost + deal.financingCost + deal.closingBuy + deal.closingSell;
  // The explorer's three cases (engine costs at the stress corner and a month later; the loan sized on the expected numbers).
  const d = dealInputs(rehab, inputs);
  const sized = { resale: deal.arv, rehab: deal.rehabWithReserve };
  const longer = { ...d, holdingMonths: strategy.months + 1 };
  const at = (resale: number, work: number, x: typeof d) => costsAt(price, resale, work, x, sized);
  const baseLater = at(deal.arv, deal.rehabWithReserve, longer);
  const down = at(deal.arv * 0.9, deal.rehabWithReserve * 1.2, d);
  const downLater = at(deal.arv * 0.9, deal.rehabWithReserve * 1.2, longer);
  const caseOf = (id: SampleCase["id"], name: string, resale: number, work: number, profit: number, months: number, carry: number): SampleCase => ({ id, name, profit, resale, purchase: price, work, other: resale - profit - price - work, months, carry });
  // What one more month costs, as the difference of the two figures shown, in whole dollars (as `monthCost` below):
  // "leaves $13,238 … one extra month adds $4,276, leaving $8,962" then adds up as it is read at every level of work
  // (the public sample page lets the level be chosen, 2026-12-02; the unrounded difference was a dollar off at one).
  const month = (now: number, later: number) => Math.round(now) - Math.round(later);
  const cases: SampleCase[] = [
    caseOf("base", "Base case", deal.arv, deal.rehabWithReserve, deal.profit, strategy.months, month(deal.profit, baseLater.profit)),
    caseOf("downside", "Downside", deal.arv * 0.9, deal.rehabWithReserve * 1.2, down.profit, strategy.months, month(down.profit, downLater.profit)),
    caseOf("later", "Downside +1 month", deal.arv * 0.9, deal.rehabWithReserve * 1.2, downLater.profit, strategy.months + 1, month(down.profit, downLater.profit)),
  ];
  // The month's cost as the difference of the two figures shown, in whole dollars, so the sentence that names all
  // three adds up as it is read.
  return { strategy, target: inputs.targetProfit, deal, standing: dealStanding(toneInput(deal)), rehab, reserve: deal.rehabWithReserve - rehab, cash: live.cashNeeded, otherCosts, downside, monthCost: Math.round(downside) - Math.round(downsideLater), downsideLater, cases };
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

/**
 * The sample as it stands now (the price, the level and the crew chosen), for the whole house's three figures in
 * "See the work" (components/landing/before-after.tsx; on the first screen until 2026-12-01): the panel's own figures,
 * from the panel's own function, so the two cannot disagree.
 */
export function useSampleNow(): { price: number; asking: number; level: string; months: number; deal: DealResult; standing: Standing } {
  const { price, plan, crew } = useSample();
  const s = scenario(price, STRATEGIES.find((x) => x.id === plan) ?? STRATEGIES[1], crew);
  return { price, asking: ASKING, level: s.strategy.name, months: s.strategy.months, deal: s.deal, standing: s.standing };
}

/**
 * The sample as it stands now, for the landing's financial explorer (components/landing/explorer.tsx): its three cases,
 * the target, the most to offer for it (the base case's, as a result's), the price and the asking price. The panel's own
 * figures, from the panel's own function, so the explorer and the panel cannot disagree.
 */
export function useSampleCases(): { cases: SampleCase[]; target: number; maxOffer: number; price: number; asking: number; level: string; standing: Standing; downsideLater: number; downside: number; monthCost: number } {
  const { price, plan, crew } = useSample();
  const s = scenario(price, STRATEGIES.find((x) => x.id === plan) ?? STRATEGIES[1], crew);
  return { cases: s.cases, target: s.target, maxOffer: s.deal.maxAllowableOffer, price, asking: ASKING, level: s.strategy.name, standing: s.standing, downsideLater: s.downsideLater, downside: s.downside, monthCost: s.monthCost };
}

/** One of the sample's three levels of work, as the public sample page lists them. */
export interface SampleLevel {
  id: Strategy["id"];
  name: string;
  months: number;
  /** The work as entered, before the reserve. */
  work: number;
  resale: number;
  profit: number;
  standing: Standing;
}

/**
 * The sample as it stands now, line by line, for the public sample page (components/public/sample-report.tsx,
 * 2026-12-02): the three levels of work with what each leaves, which is chosen and the way to choose another, and every
 * figure of the chosen one: the work and its reserve, each cost as the engine's result has it, the cash to bring, the
 * downside and what one more month takes from it. The panel's own function again (scenario), so the page, the explorer
 * and the home page cannot disagree.
 */
export function useSampleReport(): {
  price: number;
  asking: number;
  plan: Strategy["id"];
  setPlan: (id: Strategy["id"]) => void;
  levels: SampleLevel[];
  level: string;
  months: number;
  target: number;
  work: number;
  reserve: number;
  cash: number;
  downside: number;
  downsideLater: number;
  monthCost: number;
  deal: DealResult;
  standing: Standing;
} {
  const { price, plan, setPlan, crew } = useSample();
  const all = STRATEGIES.map((st) => scenario(price, st, crew));
  const s = all.find((x) => x.strategy.id === plan) ?? all[1];
  return {
    price,
    asking: ASKING,
    plan: s.strategy.id,
    setPlan,
    levels: all.map((x) => ({ id: x.strategy.id, name: x.strategy.name, months: x.strategy.months, work: x.rehab, resale: x.strategy.arv, profit: x.deal.profit, standing: x.standing })),
    level: s.strategy.name,
    months: s.strategy.months,
    target: s.target,
    work: s.rehab,
    reserve: s.reserve,
    cash: s.cash,
    downside: s.downside,
    downsideLater: s.downsideLater,
    monthCost: s.monthCost,
    deal: s.deal,
    standing: s.standing,
  };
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
 * The sample panel: the five-step line, the sentence a result says under it, where the sale price goes, the price
 * slider and the renovation level, the stress test. `realSales`: whether this deployment has real sold prices
 * connected, for the line that says what a real house's result carries besides.
 */
export function SampleDealPanel({ cta, realSales }: { cta: { href: string; label: string }; realSales: boolean }) {
  const { price, setPrice, plan, setPlan, crew, reset } = useSample();
  const s = scenario(price, STRATEGIES.find((x) => x.id === plan) ?? STRATEGIES[1], crew);
  const { deal, target, standing } = s;
  const tone = toneOf(standing);
  const t = TONE[tone];
  // The offer as a result shows it (whole dollars, rounded down), and how the price stands against it.
  const gap = offerGap(price, deal.maxAllowableOffer, meetsTarget(toneInput(deal)));
  const offer = wholeOffer(deal.maxAllowableOffer);
  const limitAt = Math.max(0, Math.min(100, ((offer - MIN) / (MAX - MIN)) * 100));
  // The sentence a result says under its line, from the same function. The sample is neither a demo result nor one on
  // real sold prices: what those add is said in the line under it.
  const sentence = dealSentences({ price, analysedPrice: ASKING, priceKind: "asking", maxOffer: deal.maxAllowableOffer, target, targetIsYours: false, rehabWithReserve: deal.rehabWithReserve, resale: deal.arv, months: s.strategy.months, profit: deal.profit, downside: deal.worstCaseProfit, demo: false, untested: false }).join(" ");
  // Where the sale price goes: the three costs and what is left, as shares of the sale price (of the costs, when they are more).
  const whole = Math.max(deal.arv, deal.totalCost);
  const share = (n: number) => `${Math.max(0, (n / whole) * 100)}%`;
  // What is left, in the dollars the screen shows: "Left for you", "Nothing left" or "Short by".
  const left = dollars(deal.profit);
  const insight =
    dollars(s.downside) < 0
      ? { title: "The downside loses money.", detail: `With resale 10% lower and the work 20% higher, the sample loses ${money(s.downside)}.` }
      : dollars(s.downside) === 0
        ? { title: "The downside leaves nothing.", detail: "With resale 10% lower and the work 20% higher, the sample makes nothing." }
        : dollars(s.downsideLater) <= 0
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
        {/* As the live line's first step (components/report/deal-line.tsx): the price the deal is worked at. Moved off
            the asking price it is "Your price", and says under it what the listing asks. */}
        <Step hook="asking" label={price === ASKING ? "For sale at" : "Your price"} note={price === ASKING ? "What the sample's listing asks" : `The sample's listing asks ${money(ASKING)}`}>
          <strong className={`${BIG} text-[#141820]`} data-sample-price-shown>
            <Roll value={money(price)} />
          </strong>
        </Step>
        <Step hook="max" label="Offer up to" note={gap.kind === "none" ? `No price works for a ${money(target)} profit` : `For a ${money(target)} profit`}>
          <strong className={`${BIG} text-[#141820]`}>
            <Roll value={gap.kind === "none" ? "None" : money(offer)} />
          </strong>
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
          <strong className={`${BIG} text-[#141820]`}>
            <Roll value={money(deal.rehabWithReserve)} />
          </strong>
        </Step>
        <Step hook="resale" label="Sells for about" note={`After the work · ${s.strategy.months}-month hold`}>
          <strong className={`${BIG} text-[#141820]`} data-sample-arv>
            <Roll value={money(deal.arv)} />
          </strong>
        </Step>
        <Step hook="profit" label="You make about" note={`${price === ASKING ? "At the asking price" : `At your price of ${money(price)}`}, before tax`} last>
          <strong className={`${BIG} motion-safe:transition-colors motion-safe:duration-200 ${t.text}`} data-tone={tone} data-standing={standing}>
            <Roll value={signed(deal.profit)} />
          </strong>
          {/* The result's own chip and words: the colour is never the only thing that says it. */}
          <span className="mt-1.5 block" data-sample-profit-word>
            <ToneChip tone={tone} standing={standing} words={toneWords(standing, false)} />
          </span>
        </Step>
      </div>

      {/* The sentence a result says under its line (lib/engine/deal-line.ts dealSentences), in the deal's colour. */}
      <p className={`mx-5 mt-4 rounded-r-[10px] border-l-4 px-4 py-3 text-[15px] leading-relaxed text-[#1f262e] motion-safe:transition-colors motion-safe:duration-200 sm:mx-6 lg:mt-6 ${t.edge} ${t.soft}`} role="status" data-sample-verdict={tone} data-sample-standing={standing}>
        {sentence}
      </p>
      {/* Under the sample's sentence: what a real house's result carries besides. */}
      <p className="mx-5 mt-2 px-1 text-xs leading-relaxed text-[#626a77] sm:mx-6" data-sample-real>
        {realSales
          ? "That is this sample's made-up arithmetic. A result on a real house reads the same way; built on real sold prices it also says it is an estimate and how solid its own comparable sales are, and where they are weak it is worked from no more than the low end of the resale range, and says CHECK THE COMPS where it would have said GO."
          : "That is this sample's made-up arithmetic. A result on a real house reads the same way; on this site its resale numbers rest on demo sales, and it is marked DEMO."}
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
          {deal.profit > 0 && <span className={`h-full motion-safe:transition-[width] motion-safe:duration-300 ${t.bar}`} style={{ width: share(deal.profit) }} />}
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
            <span className={`h-2 w-2 rounded-full ${t.bar}`} aria-hidden />
            {left > 0 ? "Left for you" : left === 0 ? "Nothing left" : "Short by"} <span className={`tabular font-semibold ${t.text}`}>{money(deal.profit)}</span>
          </li>
          <li className="flex items-center gap-1.5 text-[#626a77]">
            Cash needed, with the sample&apos;s loan: <span className="tabular font-semibold text-[#141820]" data-sample-cash>{money(s.cash)}</span>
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
            {/* The slider says its price; where the deal stands is said once, by the sentence above (a live region). */}
            <input id="sample-price" type="range" min={MIN} max={MAX} step={1_000} value={price} onChange={(e) => setPrice(Number(e.target.value))} className="relative z-10 w-full cursor-ew-resize" aria-valuetext={money(price)} data-sample-price />
            {gap.kind !== "none" && <span className="pointer-events-none absolute top-0.5 h-5 border-l border-dashed border-[#282e39]" style={{ left: `${limitAt}%` }} aria-hidden />}
          </div>
          <div className="mt-1.5 flex justify-between gap-2 text-xs text-[#6a7280]">
            <span>{money(MIN)}</span>
            <span className={`text-center font-semibold motion-safe:transition-colors motion-safe:duration-200 ${t.text}`} data-sample-gap>
              {gap.kind === "none" ? `No price makes the ${money(target)} target` : gap.kind === "at" ? "This is the most you can offer" : `${money(gap.by)} ${gap.kind} the most you can offer`}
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
                  <span className={`tabular block text-xs ${on ? "text-[#cfd5dd]" : "text-[#626a77]"}`}>{short(workOf(st, crew))}</span>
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
          <strong className={`tabular block text-[22px] font-semibold leading-tight tracking-tight motion-safe:transition-colors ${dollars(s.downside) < 0 ? TONE.bad.text : "text-[#141820]"}`} data-sample-downside>
            {signed(s.downside)}
          </strong>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0f4] px-5 py-3.5 text-xs text-[#626a77] sm:px-6">
        <span>Sample inputs, worked out by RenoFlip&apos;s own engine: no real listing or market data. What it says describes these sample numbers only; it does not check a house.</span>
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
        <button type="button" aria-pressed={crew} onClick={() => setCrew(!crew)} className="mt-6 inline-flex items-center gap-3 text-sm font-semibold text-[#141820]" data-sample-crew data-sample-crew-labor={laborOf(plan)}>
          <span className={`relative h-5 w-9 rounded-full motion-safe:transition-colors ${crew ? "bg-orange" : "bg-[#7f8794]"}`} aria-hidden>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow motion-safe:transition-all ${crew ? "left-[18px]" : "left-0.5"}`} />
          </span>
          Try the sample crew&apos;s labor −15%
        </button>
        <p className="mt-2 text-xs text-[#626a77]">Same scope: 15% off the labor part of the work, not the materials. The resale value stays the same.</p>
      </div>
      <div>
        <div className="flex justify-between gap-4 border-b border-[#dfe3e8] pb-3 text-[11px] font-bold uppercase tracking-[0.12em] text-[#626a77]">
          <span>Choose a sample strategy</span>
          <span className="normal-case tracking-normal">The sample above moves with it</span>
        </div>
        <div className="divide-y divide-[#e6e9ee]">
          {all.map((x) => {
            const on = x.strategy.id === plan;
            const t = TONE[toneOf(x.standing)];
            return (
              <button
                key={x.strategy.id}
                type="button"
                aria-pressed={on}
                onClick={() => setPlan(x.strategy.id)}
                className={`relative grid w-full grid-cols-[1.3fr_0.8fr_1.2fr] items-center gap-3 px-1 py-5 text-left ${on ? "" : "hover:bg-white/60"}`}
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
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <strong className={`tabular text-lg font-semibold ${t.text}`}>{short(x.deal.profit)}</strong>
                    {/* The same few words a deal's card carries: "On target", "Thin downside", "Under target", "No profit", "Loss". */}
                    <StandingChip standing={x.standing} />
                  </span>
                </span>
                <i className="absolute inset-x-1 bottom-0 h-[3px] overflow-hidden rounded-full bg-[#eceff3]" aria-hidden>
                  <b className={`block h-full motion-safe:transition-[width] motion-safe:duration-300 ${on ? t.bar : "bg-[#a9b0bb]"}`} style={{ width: `${Math.max(2, Math.min(100, (x.deal.profit / Math.max(1, best.deal.profit)) * 100))}%` }} />
                </i>
              </button>
            );
          })}
        </div>
        <p className="mt-4 text-xs leading-relaxed text-[#626a77]">A sample: each strategy changes the sample&apos;s work, resale value and hold together, and the crew discount is illustrative. On a real result, Deal Studio compares approaches like these on your house, lets you change each line and type your own crew&apos;s discount. There the costs are {COSTS_IN_GENERAL}, and what a level of work adds to the sale comes from placeholder rates: an estimate, marked ESTIMATE.</p>
      </div>
    </div>
  );
}

/**
 * The sample where it starts (the asking price, the market-ready level, no crew discount), for the sign-in pages'
 * preview (components/app/auth-preview.tsx): its figures are these and no others, so the two cannot disagree.
 */
export function sampleAtStart(): { asking: number; target: number; months: number; deal: DealResult; standing: Standing } {
  const s = scenario(ASKING, STRATEGIES[1], false);
  return { asking: ASKING, target: s.target, months: s.strategy.months, deal: s.deal, standing: s.standing };
}
