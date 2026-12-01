"use client";

import { useState } from "react";
import Link from "next/link";
import { wholeOffer } from "@/lib/engine/deal";
import { toneOf, toneWords } from "@/lib/engine/deal-line";
import { Icon } from "@/components/ui/icon";
import { Roll } from "./roll";
import { useSampleCases, type SampleCase } from "./sample-deal";

/*
 * The landing's financial explorer (2026-12-01, the owner's design concept: "The numbers, in perspective. See the upside.
 * Make room for the downside."). The sample house as it stands in the sample panel (its price, its level of work, its
 * crew), in three cases: the base case, the downside (resale 10% lower, the work 20% higher) and the downside a month
 * late ("Downside +1 month": never the bare "+1 month", which on a result is the plan as expected held a month longer,
 * components/report/deal-line.tsx). Every figure is the sample panel's own, from the engine's functions
 * (components/landing/sample-deal.tsx useSampleCases): nothing here is typed. Marked SAMPLE DATA, as the panel is.
 */

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : ""}${money(n)}`;
const short = (n: number) => {
  const k = (Math.abs(n) / 1000).toFixed(1);
  return `${n < 0 && Number(k) !== 0 ? "−" : ""}$${k}k`;
};
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** The profit's colour on the dark ground: the result's own rule for the base case, the sign for the stressed ones. */
const DARK_TONE = { good: "text-[#8fe0ad]", thin: "text-[#f3c77b]", bad: "text-[#ff9c8a]" } as const;

export function Explorer({ studioHref }: { studioHref: string }) {
  const now = useSampleCases();
  const [pick, setPick] = useState<SampleCase["id"]>("base");
  const c = now.cases.find((x) => x.id === pick) ?? now.cases[0];
  const base = now.cases[0];
  const tone = pick === "base" ? toneOf(now.standing) : Math.round(c.profit) > 0 ? "good" : Math.round(c.profit) === 0 ? "thin" : "bad";
  const offer = wholeOffer(now.maxOffer);
  const headroom = offer - now.price;
  const whole = Math.max(c.resale, c.purchase + c.work + c.other);
  const share = (n: number) => `${Math.max(0, (n / whole) * 100)}%`;
  const top = Math.max(1, ...now.cases.map((x) => Math.abs(x.profit)));
  const down = now.cases[1];
  const later = now.cases[2];
  const insight =
    Math.round(down.profit) <= 0
      ? { title: "The downside loses money.", detail: `Resale −10% and renovation +20% leave ${signed(down.profit)}.` }
      : Math.round(later.profit) <= 0
        ? { title: "One extra month could erase the downside cushion.", detail: `Resale −10% and renovation +20% leave ${money(down.profit)}. One extra month adds ${money(down.carry)} in holding and loan costs, leaving ${signed(later.profit)}.` }
        : { title: "The downside holds, even a month late.", detail: `Resale −10% and renovation +20% leave ${money(down.profit)}. One extra month adds ${money(down.carry)}, leaving ${signed(later.profit)}.` };
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-14" data-explorer>
      {/* The explorer card. */}
      <div className="min-w-0 overflow-hidden rounded-[18px] border border-[#2c362d] bg-[#172019]" data-explorer-card>
        <div className="flex items-center justify-between gap-3 border-b border-[#2c362d] px-5 py-3.5 text-sm">
          <span className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[#ff6a3d] text-[11px] font-black text-[#111416]" aria-hidden>
              R
            </span>
            <strong className="font-semibold text-[#f3f3ed]">A sample house</strong>
            <span className="text-xs text-[#9aa49a]">Financial explorer</span>
          </span>
          <span className="rounded-[4px] border border-[#46524a] px-2 py-0.5 text-[11px] font-bold tracking-[0.05em] text-[#c9d2c7]" data-explorer-tag>
            SAMPLE DATA
          </span>
        </div>
        <div className="p-5 sm:p-6">
          <div className="grid grid-cols-3 gap-1 rounded-[10px] border border-[#2f3a31] bg-[#121914] p-1" role="tablist" aria-label="The sample's case">
            {now.cases.map((x) => {
              const on = x.id === pick;
              return (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setPick(x.id)}
                  className={`min-h-10 rounded-[8px] px-2 py-1 text-[13px] font-semibold leading-tight motion-safe:transition-colors ${on ? "bg-[#33473a] text-white" : "text-[#aeb7aa] hover:text-white"}`}
                  data-explorer-tab={x.id}
                >
                  {x.name}
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex items-center justify-between gap-3 text-xs text-[#aeb7aa]">
            <span data-explorer-case>
              {c.name} · {c.months} months
            </span>
            {pick === "base" ? (
              <span className={`rounded-[5px] border border-current px-1.5 py-0.5 font-semibold ${DARK_TONE[tone]}`} data-explorer-word data-standing={now.standing}>
                {toneWords(now.standing, false)}
              </span>
            ) : (
              <span className="text-[#9aa49a]">{pick === "downside" ? "Resale −10%, work +20%" : "The downside, one month later"}</span>
            )}
          </div>
          <p className={`tabular mt-2 text-[44px] font-semibold leading-none tracking-[-0.05em] motion-safe:transition-colors sm:text-[56px] ${DARK_TONE[tone]}`} data-explorer-profit>
            <Roll value={signed(c.profit)} />
          </p>
          <p className="mt-2 text-sm text-[#c9cec6]">
            Projected profit <span className="ml-1 text-xs text-[#8f988f]">after modeled costs · before tax</span>
          </p>

          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#2c362d] pt-4">
            <div className="min-w-0 border-r border-[#2c362d] pr-4">
              {/* The result's own words for it ("Offer up to"), as in the sample's line below. */}
              <p className="text-xs text-[#aeb7aa]">Offer up to</p>
              <p className="tabular mt-1 text-[22px] font-semibold tracking-[-0.03em] text-[#f3f3ed]" data-explorer-max>
                {offer > 0 ? money(offer) : "None"}
              </p>
              <p className="text-xs text-[#8f988f]">For a {money(now.target)} target profit · base case</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#aeb7aa]">Profit margin</p>
              <p className="tabular mt-1 text-[22px] font-semibold tracking-[-0.03em] text-[#f3f3ed]" data-explorer-margin>
                {c.resale > 0 ? pct(c.profit / c.resale) : "—"}
              </p>
              <p className="text-xs text-[#8f988f]">Pre-tax profit ÷ resale</p>
            </div>
          </div>

          <div className="mt-5 border-t border-[#2c362d] pt-4">
            <div className="flex items-baseline justify-between gap-3 text-xs text-[#aeb7aa]">
              <span>One extra month of carry</span>
              <span className="tabular font-semibold text-[#f3c77b]" data-explorer-carry>
                {money(c.carry)}
              </span>
            </div>
            <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[#2a332b]" aria-hidden>
              <span className="h-full bg-[#7d9a7f] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(c.purchase) }} />
              <span className="h-full bg-[#ff8055] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(c.work) }} />
              <span className="h-full bg-[#b9c2b6] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(c.other) }} />
              {c.profit > 0 && <span className="h-full bg-[#d7f0a6] motion-safe:transition-[width] motion-safe:duration-300" style={{ width: share(c.profit) }} />}
            </div>
            <ul className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#aeb7aa] sm:grid-cols-4">
              {(
                [
                  ["bg-[#7d9a7f]", "Purchase", c.purchase],
                  ["bg-[#ff8055]", "Work + reserve", c.work],
                  ["bg-[#b9c2b6]", "Other costs", c.other],
                  ["bg-[#d7f0a6]", "Profit", c.profit],
                ] as const
              ).map(([dot, name, v]) => (
                <li key={name} className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 shrink-0 rounded-[2px] ${dot}`} aria-hidden />
                    {name}
                  </span>
                  <span className="tabular block font-semibold text-[#f3f3ed]">{signed(v)}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* The three cases side by side: the profit each leaves, above the line or under it. */}
          <div className="mt-6 border-t border-[#2c362d] pt-5" data-explorer-bars>
            <p className="text-center text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8f988f]">Modeled net profit</p>
            <div className="mt-3 grid grid-cols-3 items-end gap-4">
              {now.cases.map((x) => {
                const h = Math.max(3, Math.round((Math.abs(x.profit) / top) * 88));
                const on = x.id === pick;
                return (
                  <button key={x.id} type="button" onClick={() => setPick(x.id)} className="flex min-w-0 flex-col items-center" aria-label={`${x.name}: ${signed(x.profit)}`}>
                    <span className={`tabular text-sm font-semibold ${Math.round(x.profit) < 0 ? "text-[#ff9c8a]" : "text-[#f3f3ed]"}`}>{short(x.profit)}</span>
                    <span className="mt-1.5 flex h-[92px] w-full items-end justify-center border-b border-[#46524a]">
                      {x.profit > 0 && <span className={`w-[64%] rounded-t-[4px] motion-safe:transition-[height] motion-safe:duration-300 ${on ? "bg-[#c8ddcc]" : "bg-[#55705a]"}`} style={{ height: `${h}px` }} />}
                    </span>
                    <span className="flex h-[24px] w-full justify-center">{x.profit < 0 && <span className="w-[64%] rounded-b-[4px] bg-[#c4614f]" style={{ height: `${Math.min(24, h)}px` }} />}</span>
                    <span className={`mt-1 text-xs ${on ? "font-semibold text-white" : "text-[#aeb7aa]"}`}>{x.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex gap-3 rounded-[10px] border border-[#5b4a2e] bg-[#241f15] px-4 py-3 text-sm" data-explorer-insight>
            <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-[#f3c77b]" />
            <div className="min-w-0">
              <strong className="font-semibold text-[#f3c77b]">{insight.title}</strong>
              <p className="mt-0.5 text-[#d8d2c4]">{insight.detail}</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2c362d] px-5 py-3 text-xs text-[#8f988f]">
          <span>Sample inputs · not a real property</span>
          <Link href={studioHref} className="font-semibold text-[#ffbe95] underline-offset-4 hover:underline">
            Open Deal Studio ↗
          </Link>
        </div>
      </div>

      {/* Work backward from your goal. */}
      <div className="min-w-0" data-explorer-side>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#aeb7aa]">Work backward from your goal</p>
        <h3 className="mt-3 text-balance text-[30px] font-semibold leading-[1.08] tracking-[-0.045em] text-[#f3f3ed] sm:text-[34px]">
          A promising price
          <br />
          isn&apos;t your offer price.
        </h3>
        <dl className="mt-6 divide-y divide-[#2c362d] border-y border-[#2c362d] text-sm">
          <div className="flex items-baseline justify-between gap-3 py-3">
            <dt className="text-[#aeb7aa]">Scenario</dt>
            <dd className="font-semibold text-[#f3f3ed]">{base.name}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-3">
            <dt className="text-[#aeb7aa]">Target profit</dt>
            <dd className="tabular font-semibold text-[#f3f3ed]">{money(now.target)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-3">
            <dt className="text-[#aeb7aa]">Sample purchase</dt>
            <dd className="tabular font-semibold text-[#f3f3ed]" data-explorer-price>
              {money(now.price)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-4">
            <dt className="text-[#f3f3ed]">
              Offer up to
              <br />
              <span className="text-[#aeb7aa]">for that target</span>
            </dt>
            <dd className="tabular text-[32px] font-semibold tracking-[-0.04em] text-[#ff9b6e]" data-explorer-offer>
              {offer > 0 ? money(offer) : "None"}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-sm font-semibold text-[#e5e7e0]" data-explorer-headroom>
          {offer <= 0 ? `No price makes the ${money(now.target)} target in this sample.` : headroom >= 0 ? `${money(headroom)} of purchase-price headroom under the selected assumptions.` : `The sample's price is ${money(-headroom)} above the most to offer.`}
        </p>
        <p className="mt-1 text-xs text-[#8f988f]">This financial limit depends on the assumptions. It does not check value or condition.</p>

        <button type="button" onClick={() => setPick("later")} className="mt-6 block w-full rounded-[12px] border border-[#5b4a2e] bg-[#1c1913] p-4 text-left hover:border-[#8a6f42]" data-explorer-later>
          <span className="flex items-center justify-between gap-3 text-xs text-[#d8d2c4]">
            What if the sale takes one more month?
            <span aria-hidden>↗</span>
          </span>
          <span className={`tabular mt-2 block text-[32px] font-semibold tracking-[-0.04em] ${Math.round(later.profit) < 0 ? "text-[#ff9c8a]" : "text-[#f3f3ed]"}`}>{signed(later.profit)}</span>
          <span className="text-xs text-[#9a9384]">Projected profit · downside plus one month</span>
        </button>

        <p className="mt-6 text-sm font-semibold text-[#f3f3ed]">Your assumptions. Your decision.</p>
        <p className="mt-1 text-sm leading-relaxed text-[#aeb7aa]">On a real house, a full analysis lets you change the price, the renovation, the loan and the timeline, and every number follows.</p>
        <Link href={studioHref} className="mt-4 inline-flex min-h-11 items-center gap-2 border-b border-[#6b766b] text-sm font-semibold text-[#f3f3ed] hover:border-white">
          Make the plan yours <Icon name="arrow" className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
