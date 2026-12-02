"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { toneOf, toneWords } from "@/lib/engine/deal-line";
import { TYPICAL_MONEY } from "@/lib/engine/money";
import { STATE_CODES, StateName, stateName } from "@/lib/engine/states";
import { CALC_BOUNDS, flipCalc, seventyRuleOffer, startInput, type CalcInput, type CalcNumber } from "@/lib/public/flip-calc";
import { CALCULATOR_RATES_FOLD, MoneyCostLines, MoneyPaidFor } from "@/components/numbers/lines-table";
import { Choice, NumberField } from "@/components/public/number-field";

/*
 * The public flip calculator (/house-flipping-calculator, 2026-12-02): a visitor's own price, renovation, resale value,
 * months and state in, and out of it what a result shows: the profit, the most to offer for the profit wanted, the cash
 * to bring, the downside, and every cost on a line of its own. All of it is lib/public/flip-calc.ts (the engine a result
 * uses, on the typical numbers and the house's state's), worked in the browser: no account, no photo, no sold price
 * looked up, nothing asked of a server.
 *
 * The cost table is the app's own (components/numbers/lines-table.tsx MoneyCostLines and MoneyPaidFor, on a light
 * paper as in the workspace), so a line here is named, sourced and explained exactly as on a result, in every state,
 * and in whole dollars that add up (lib/engine/shown.ts). Where that table says a rate of the visitor's own can be
 * entered, it points at the fold on this page that holds them.
 *
 * It checks neither the resale value nor the renovation typed into it: it says so under the result.
 *
 * `asOf`: today's date as the server read it, so the page and the browser work the same closing day.
 */

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;
const pct = (n: number, digits = 1) => `${+(n * 100).toFixed(digits)}%`;
const DARK_TONE = { good: "text-[#8fe0ad]", thin: "text-[#f3c77b]", bad: "text-[#ff9c8a]" } as const;
const PAPER_TONE = { good: "text-good", thin: "text-thin", bad: "text-bad" } as const;

/** A row of the table on its light paper, in the app's own lines' type. */
function Row({ k, v, sub, strong, hook, tone }: { k: string; v: string; sub?: string; strong?: boolean; hook: string; tone?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1.5 text-sm ${strong ? "font-bold text-ink-950" : "text-ink-700"}`} data-calc-row={hook}>
      <span className="min-w-0">
        {k}
        {sub && <span className="block text-[11px] font-normal leading-snug text-ink-500">{sub}</span>}
      </span>
      <span className={`tabular shrink-0 ${tone ?? ""}`} data-calc-row-value>
        {v}
      </span>
    </div>
  );
}

export function FlipCalculator({ initial, asOf }: { initial: CalcInput; asOf: string }) {
  const stateId = useId();
  const [input, setInput] = useState<CalcInput>(initial);
  // The fields keep their own text: a reset gives them new ones.
  const [round, setRound] = useState(0);
  const r = useMemo(() => flipCalc(input, asOf), [input, asOf]);
  const set = (key: CalcNumber) => (n: number) => setInput((x) => ({ ...x, [key]: n }));
  const field = (key: CalcNumber, label: string, kind: "money" | "count" | "percent", hint?: string) => (
    <NumberField key={`${key}-${round}`} hook={key} label={label} hint={hint} kind={kind} value={input[key]} min={CALC_BOUNDS[key].min} max={CALC_BOUNDS[key].max} onChange={set(key)} />
  );

  const s = r.shown;
  const tone = toneOf(r.standing);
  const gap = r.offer - s.purchase;
  const rule = Math.round(seventyRuleOffer(r.input.resale, r.input.rehab));
  const washington = r.input.state === "WA";
  const place = stateName(r.input.state);

  return (
    <div data-flip-calculator>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
        {/* What the visitor knows. */}
        <form className="min-w-0 rounded-[16px] border border-[#2c362d] bg-[#161c17] p-5 sm:p-7" onSubmit={(e) => e.preventDefault()} aria-label="Your deal" data-calc-form>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">Your deal</h2>
            <button
              type="button"
              onClick={() => {
                setInput(startInput());
                setRound((n) => n + 1);
              }}
              className="inline-flex min-h-11 items-center text-xs font-semibold text-[#ffbe95] underline-offset-4 hover:underline"
              data-calc-reset
            >
              Back to the example
            </button>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
            {field("price", "Purchase price", "money", "What you would pay for the house")}
            {field("rehab", "Renovation cost", "money", "Your figure, before any reserve")}
            {field("resale", "Resale value after the work", "money", "What you expect it to sell for")}
            {field("months", "Months from purchase to sale", "count", "The work and the time to sell")}
            {field("target", "Profit you want", "money", "The offer limit is worked back from it")}
            <Choice label="How you pay" hook="pay" value={input.loan ? "loan" : "cash"} onChange={(id) => setInput((x) => ({ ...x, loan: id === "loan" }))} options={[{ id: "loan", label: "With a loan" }, { id: "cash", label: "All cash" }]} />
            <div className="min-w-0 sm:col-span-2">
              <label htmlFor={stateId} className="block text-[13px] font-semibold text-[#f3f3ed]">
                State the house is in
              </label>
              <select
                id={stateId}
                value={input.state}
                onChange={(e) => setInput((x) => ({ ...x, state: e.target.value }))}
                aria-describedby={`${stateId}-hint`}
                className="mt-1.5 min-h-11 w-full rounded-[8px] border border-[#3a443b] bg-[#121914] px-3 text-[15px] font-semibold text-[#f3f3ed] outline-none focus:border-[#ff8055]"
                data-calc-state
              >
                {STATE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {StateName(code)}
                  </option>
                ))}
              </select>
              <p id={`${stateId}-hint`} className="mt-1 text-xs leading-snug text-[#8f988f]">
                The state decides the tax on the sale, the typical insurance and property tax, and who customarily pays the owner&apos;s title policy. Each is named with its source in the table below.
              </p>
            </div>
          </div>

          <details className="group mt-6 border-t border-[#2c362d] pt-4" data-calc-more>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[#f3f3ed] [&::-webkit-details-marker]:hidden">
              {CALCULATOR_RATES_FOLD}
              <span className="text-xs font-normal text-[#8f988f] group-open:hidden">Typical numbers; change them</span>
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-5 pb-1 sm:grid-cols-2">
              {input.loan && field("rate", "Interest rate, a year", "percent")}
              {input.loan && field("points", "Points on the loan", "percent")}
              {input.loan && field("purchaseShare", "Share of the price the lender funds", "percent", `The loan also funds ${pct(TYPICAL_MONEY.lender.rehabShare)} of the renovation, and is never more than ${pct(TYPICAL_MONEY.lender.resaleCap)} of the resale value`)}
              {field("commission", "Agents' commission on the sale", "percent")}
              {field("reserve", "Reserve on the renovation", "percent", "Added to your renovation figure")}
              {washington ? (
                <p className="self-center text-xs leading-relaxed text-[#8f988f] sm:col-span-2" data-calc-wa-tax>
                  The tax on a sale in Washington is the state&apos;s excise tax, worked out by its own table: there is no rate to enter.
                </p>
              ) : (
                <div className="min-w-0 sm:col-span-2">
                  <Choice label={`Transfer taxes in ${place}`} hook="tax" value={input.ownTax ? "own" : "state"} onChange={(id) => setInput((x) => ({ ...x, ownTax: id === "own" }))} options={[{ id: "state", label: "As RenoFlip has them" }, { id: "own", label: "My own rates" }]} />
                  {input.ownTax && (
                    <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
                      {field("transferTax", "Transfer tax on the sale", "percent", "Of the sale price, the part you pay as the seller; 0 for none")}
                      {field("buyTax", "Transfer tax on the purchase", "percent", "Of the price you pay, where the buyer pays one; 0 for none")}
                    </div>
                  )}
                </div>
              )}
            </div>
          </details>
        </form>

        {/* What it comes to. */}
        <div className="min-w-0" data-calc-result>
          {/* One sentence for a screen reader when the answer changes, in place of every figure in the panel being read out. */}
          <p className="sr-only" aria-live="polite" aria-atomic="true" data-calc-said>
            {toneWords(r.standing, true)}. Profit {signed(s.profit)}. {r.offer > 0 ? `Offer up to ${money(r.offer)}.` : "No price makes the profit you want."}
          </p>
          <div className="rounded-[16px] border border-[#2c362d] bg-[#172019] p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#aeb7aa]">
              <span>Projected profit · before tax</span>
              <span className={`rounded-[5px] border border-current px-1.5 py-0.5 font-semibold ${DARK_TONE[tone]}`} data-calc-standing={r.standing}>
                {toneWords(r.standing, true)}
              </span>
            </div>
            <p className={`tabular mt-2 text-[44px] font-semibold leading-none tracking-[-0.05em] sm:text-[56px] ${DARK_TONE[tone]}`} data-calc-profit>
              {signed(s.profit)}
            </p>
            <p className="mt-2 text-sm text-[#c9cec6]">
              {s.resale > 0 ? `${pct(s.profit / s.resale)} of the resale value` : "Enter a resale value"}
              <span className="ml-2 text-xs text-[#8f988f]">after every cost below</span>
            </p>

            <dl className="mt-5 divide-y divide-[#2c362d] border-y border-[#2c362d] text-sm">
              <div className="flex items-baseline justify-between gap-4 py-3.5">
                <dt className="text-[#c9cec6]">
                  Offer up to
                  <span className="block text-xs text-[#8f988f]">for a {money(r.input.target)} profit</span>
                </dt>
                <dd className="tabular text-right text-[24px] font-semibold tracking-[-0.03em] text-[#ff9b6e]" data-calc-offer>
                  {r.offer > 0 ? money(r.offer) : "None"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[#c9cec6]">
                  Cash to bring
                  <span className="block text-xs text-[#8f988f]">every cost paid before the sale, less the loan</span>
                </dt>
                <dd className="tabular text-right font-semibold text-[#e5e7e0]" data-calc-cash>
                  {money(r.live.cashNeeded)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[#c9cec6]">
                  Downside
                  <span className="block text-xs text-[#8f988f]">resale 10% lower, the work with its reserve 20% higher</span>
                </dt>
                <dd className={`tabular text-right font-semibold ${Math.round(r.downside) < 0 ? DARK_TONE.bad : "text-[#e5e7e0]"}`} data-calc-downside>
                  {signed(r.downside)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[#c9cec6]">
                  Downside, one month late
                  <span className="block text-xs text-[#8f988f]">one more month of holding and interest on top</span>
                </dt>
                <dd className={`tabular text-right font-semibold ${Math.round(r.downsideLater) < 0 ? DARK_TONE.bad : "text-[#e5e7e0]"}`} data-calc-later>
                  {signed(r.downsideLater)}
                </dd>
              </div>
            </dl>

            <p className="mt-4 text-sm font-semibold text-[#e5e7e0]" data-calc-gap>
              {r.offer <= 0
                ? `No price makes a ${money(r.input.target)} profit with these numbers.`
                : gap === 0
                  ? "Your price is at the limit."
                  : gap > 0
                    ? `Your price is ${money(gap)} under the limit.`
                    : `Your price is ${money(-gap)} over the limit for a ${money(r.input.target)} profit.`}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#8f988f]" data-calc-rule>
              The 70% rule would say {rule > 0 ? money(rule) : "no offer"} for this house.{" "}
              <Link href="/guides/maximum-allowable-offer" className="font-medium text-[#c9cec6] underline underline-offset-2 hover:text-white">
                Why the two differ
              </Link>
            </p>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[#8f988f]">
            The arithmetic is exact; the answer is only as good as the resale value and the renovation cost you typed. This calculator checks neither. Estimates, not an appraisal.
          </p>
        </div>
      </div>

      {/* Every cost on a line of its own: the app's own table, on its light paper. */}
      <div className="mt-10">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">Where the money goes</h2>
        <p className="mt-2 max-w-[720px] text-sm leading-relaxed text-[#aeb7aa]">The same table a RenoFlip result shows, for a house in {place}. A figure marked est. comes from a secondary source, named beside it.</p>
        <div className="on-day mt-4 rounded-[16px] bg-white p-5 text-ink-950 sm:p-7" data-calc-costs>
          <div className="pb-2">
            <Row hook="purchase" k="Purchase price" v={money(s.purchase)} />
            <Row hook="rehab" k="Renovation, with its reserve" v={money(s.rehab)} sub={`${money(r.input.rehab)} as you entered it, and a ${pct(r.input.reserve)} reserve of ${money(s.rehab - Math.round(r.input.rehab))} for what turns up once the work starts.`} />
          </div>
          <MoneyCostLines lines={r.lines} shown={s.money ?? undefined} ownRate="calculator" />
          <div className="border-t border-ink-200 pt-2">
            <Row hook="total" strong k="Total project cost" v={money(s.total)} />
            <Row hook="resale" k="Resale value after the work" v={money(s.resale)} />
            <Row hook="profit" strong k="Profit, before tax" v={signed(s.profit)} tone={PAPER_TONE[tone]} />
          </div>
          <div className="mt-3 border-t border-ink-200 pt-3">
            <MoneyPaidFor lines={r.lines} />
          </div>
        </div>
      </div>
    </div>
  );
}
