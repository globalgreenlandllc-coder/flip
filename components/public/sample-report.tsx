"use client";

import { wholeOffer } from "@/lib/engine/deal";
import { toneOf, toneWords } from "@/lib/engine/deal-line";
import { TYPICAL_FOR_EVERYONE } from "@/lib/engine/money";
import { wholeLines } from "@/lib/seo/whole-lines";
import { StandingChip } from "@/components/ui/tone";
import { useSampleReport } from "@/components/landing/sample-deal";

/*
 * The public sample page's report (/sample-property-analysis, 2026-12-02): the home page's sample house, written out
 * the way a result is read: the three levels of work and what each leaves, then the chosen level line by line (what is
 * paid, what the sale brings, what is left), the most to offer for the target, the cash to bring, and the downside.
 *
 * Nothing here is typed: every figure is the sample's own, from the engine's functions
 * (components/landing/sample-deal.tsx useSampleReport), so this page, the explorer beside it and the home page say the
 * same numbers. The cost lines are shown in whole dollars that add up to the total shown (lib/seo/whole-lines.ts).
 * Marked SAMPLE DATA: the house, its price, its work and its resale value are made up.
 *
 * What a line is made of (title, escrow, points, excise tax) is said only while the sample is worked with the itemised
 * typical numbers (lib/engine/money.ts TYPICAL_FOR_EVERYONE), which is when the engine counts those lines one by one.
 * `realSales`: real sold prices are connected here, so a real house's resale value is an estimate from comparable
 * sales; where they are not, that is not said.
 */

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;
const DARK_TONE = { good: "text-[#8fe0ad]", thin: "text-[#f3c77b]", bad: "text-[#ff9c8a]" } as const;

const TH = "px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-[#aeb7aa]";
const TD = "px-4 py-3 align-top";

export function SampleReport({ realSales }: { realSales: boolean }) {
  const r = useSampleReport();
  const itemised = TYPICAL_FOR_EVERYONE;
  const d = r.deal;
  const tone = toneOf(r.standing);
  const offer = wholeOffer(d.maxAllowableOffer);
  // The costs in whole dollars that add up to the total shown under them.
  const [purchase, work, reserve, buying, loan, holding, selling] = wholeLines([d.purchasePrice, r.work, r.reserve, d.closingBuy, d.financingCost, d.holdingCost, d.closingSell]);
  const total = purchase + work + reserve + buying + loan + holding + selling;
  const costs: { name: string; note: string; amount: number }[] = [
    { name: "Purchase price", note: r.price === r.asking ? "What the sample's listing asks" : `The sample's listing asks ${money(r.asking)}`, amount: purchase },
    { name: "Renovation", note: `The ${r.level.toLowerCase()} level of work, as priced`, amount: work },
    { name: "Reserve for what photos cannot show", note: "Added to the work by RenoFlip; yours to change", amount: reserve },
    { name: "Buying costs", note: itemised ? "Title, escrow and other closing costs on the purchase" : "Closing costs on the purchase", amount: buying },
    { name: "Loan costs", note: itemised ? `Interest, points, lender fees and draw fees over ${r.months} months` : `The loan's cost over ${r.months} months`, amount: loan },
    { name: "Holding costs", note: itemised ? `Property tax, insurance and utilities over ${r.months} months` : `Holding the house for ${r.months} months`, amount: holding },
    { name: "Selling costs", note: itemised ? "Agent commission, excise tax, title and escrow on the sale" : "Closing costs on the sale", amount: selling },
  ];
  return (
    <div data-sample-report>
      {/* The three levels of work: one is shown below at a time, and choosing another shows that one. */}
      <div role="group" aria-label="The level of work shown below" className="overflow-x-auto rounded-[14px] border border-[#2c362d] bg-[#161c17]">
        <table className="w-full border-collapse text-sm sm:min-w-[620px]" data-sample-levels>
          <caption className="sr-only">The sample house at three levels of renovation</caption>
          <thead>
            <tr className="border-b border-[#2c362d]">
              <th scope="col" className={TH}>
                Level of work
              </th>
              <th scope="col" className={TH}>
                Renovation
              </th>
              <th scope="col" className={`${TH} hidden sm:table-cell`}>
                Resale value
              </th>
              <th scope="col" className={`${TH} hidden sm:table-cell`}>
                Hold
              </th>
              <th scope="col" className={TH}>
                Profit
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2c362d]">
            {r.levels.map((l) => {
              const on = l.id === r.plan;
              return (
                <tr key={l.id} className={on ? "bg-[#1f2a21]" : ""} data-sample-level={l.id} {...(on ? { "data-on": "" } : {})}>
                  <th scope="row" className={`${TD} text-left font-semibold text-[#f3f3ed]`}>
                    <button type="button" aria-pressed={on} onClick={() => r.setPlan(l.id)} className="inline-flex min-h-11 items-center gap-2 text-left underline-offset-4 hover:underline">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${on ? "bg-[#ff8055]" : "border border-[#6b766b]"}`} aria-hidden />
                      {l.name}
                      {on && <span className="sr-only"> (shown below)</span>}
                    </button>
                  </th>
                  <td className={`${TD} tabular pt-[22px] text-[#e5e7e0]`}>{money(l.work)}</td>
                  <td className={`${TD} tabular hidden pt-[22px] text-[#e5e7e0] sm:table-cell`}>{money(l.resale)}</td>
                  <td className={`${TD} hidden pt-[22px] text-[#e5e7e0] sm:table-cell`}>{l.months} months</td>
                  <td className={`${TD} pt-[18px]`}>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <strong className={`tabular font-semibold ${DARK_TONE[toneOf(l.standing)]}`}>{signed(l.profit)}</strong>
                      <StandingChip standing={l.standing} onDark />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#8f988f]">
        Sample data. Each level changes the sample&apos;s work, resale value and hold together (the resale value and the hold are in the lines below). Choose a level to see it line by line; the explorer further down follows.
      </p>

      {/* The chosen level, line by line. */}
      <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
        <div className="min-w-0">
          <h3 className="text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]" data-sample-level-name>
            {r.level}: where the money goes
          </h3>
          <p className="mt-1 text-xs text-[#8f988f]" data-sample-hold>
            Held {r.months} months from purchase to sale
          </p>
          <div className="mt-4 overflow-x-auto rounded-[14px] border border-[#2c362d] bg-[#161c17]">
            <table className="w-full border-collapse text-sm" data-sample-costs>
              <caption className="sr-only">Every cost of the sample deal at the {r.level.toLowerCase()} level, the resale value and the profit</caption>
              <tbody className="divide-y divide-[#2c362d]">
                {costs.map((c) => (
                  <tr key={c.name}>
                    <th scope="row" className={`${TD} text-left font-normal`}>
                      <span className="block font-medium text-[#f3f3ed]">{c.name}</span>
                      <span className="block text-xs text-[#8f988f]">{c.note}</span>
                    </th>
                    <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#e5e7e0]`}>{money(c.amount)}</td>
                  </tr>
                ))}
                <tr className="bg-[#1b231d]">
                  <th scope="row" className={`${TD} text-left font-semibold text-[#f3f3ed]`}>
                    All costs
                  </th>
                  <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#f3f3ed]`} data-sample-total>
                    {money(total)}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className={`${TD} text-left font-normal`}>
                    <span className="block font-medium text-[#f3f3ed]">Resale value after the work</span>
                    <span className="block text-xs text-[#8f988f]">{realSales ? "The sample's own; on a real house, an estimate from comparable sales" : "The sample's own figure"}</span>
                  </th>
                  <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#e5e7e0]`} data-sample-resale>
                    {money(d.arv)}
                  </td>
                </tr>
                <tr className="bg-[#1b231d]">
                  <th scope="row" className={`${TD} text-left font-semibold text-[#f3f3ed]`}>
                    Profit <span className="font-normal text-[#8f988f]">before tax</span>
                  </th>
                  <td className={`${TD} tabular whitespace-nowrap text-right text-[18px] font-semibold ${DARK_TONE[tone]}`} data-sample-profit>
                    {signed(Math.round(d.arv) - total)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0">
          <h3 className="text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">What the numbers say</h3>
          <dl className="mt-4 divide-y divide-[#2c362d] rounded-[14px] border border-[#2c362d] bg-[#161c17] text-sm">
            <div className="flex items-baseline justify-between gap-4 px-4 py-3.5">
              <dt className="text-[#c9cec6]">Where it stands</dt>
              <dd className={`text-right font-semibold ${DARK_TONE[tone]}`} data-sample-standing={r.standing}>
                {toneWords(r.standing, false)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-3.5">
              <dt className="text-[#c9cec6]">
                Offer up to
                <span className="block text-xs text-[#8f988f]">for a {money(r.target)} target profit</span>
              </dt>
              <dd className="tabular text-right text-[20px] font-semibold text-[#ff9b6e]" data-sample-offer>
                {offer > 0 ? money(offer) : "None"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-3.5">
              <dt className="text-[#c9cec6]">
                Cash to bring
                <span className="block text-xs text-[#8f988f]">every cost paid before the sale, less what the lender funds</span>
              </dt>
              <dd className="tabular text-right font-semibold text-[#e5e7e0]" data-sample-cash>
                {money(r.cash)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-3.5">
              <dt className="text-[#c9cec6]">
                Downside
                <span className="block text-xs text-[#8f988f]">resale 10% lower, the work with its reserve 20% higher</span>
              </dt>
              <dd className={`tabular text-right font-semibold ${Math.round(r.downside) < 0 ? DARK_TONE.bad : "text-[#e5e7e0]"}`} data-sample-downside>
                {signed(r.downside)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 px-4 py-3.5">
              <dt className="text-[#c9cec6]">
                Downside, one month late
                <span className="block text-xs text-[#8f988f]">one more month of holding and loan interest: {money(r.monthCost)}</span>
              </dt>
              <dd className={`tabular text-right font-semibold ${Math.round(r.downsideLater) < 0 ? DARK_TONE.bad : "text-[#e5e7e0]"}`} data-sample-later>
                {signed(r.downsideLater)}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-[#8f988f]">
            The offer limit is the price at which the base case leaves exactly the target profit. It follows from these assumptions; it does not check the house&apos;s value or condition.
          </p>
        </div>
      </div>
    </div>
  );
}
