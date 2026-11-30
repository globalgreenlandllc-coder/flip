import Link from "next/link";
import type { Verdict } from "@/lib/engine/types";
import { NEEDS_RESALE, isDemoProvider, isNoSalesProvider, isUntestedProvider } from "@/lib/data/demo";
import { toneOf, wholeOffer } from "@/lib/engine/deal-line";
import { savedStanding } from "@/lib/usage/progress";
import { DemoTag, EstMark } from "@/components/ui/demo";
import { VerdictBadge } from "@/components/ui/verdict";
import { Icon } from "@/components/ui/icon";
import { hostName, money, shortDay } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import type { DealSummary } from "./deal-card";

/**
 * A saved deal in three of the deal line's numbers (components/report/deal-line.tsx): for sale at, offer up to, you
 * make about, with where it stands in words and the one colour rule (lib/engine/deal-line.ts, as its card and its own
 * page). They are the analysis' numbers, as the Deal table keeps them; a deal with a Deal Studio scenario says so,
 * since the scenario's own numbers open with the deal. Each figure built on the resale keeps its mark: DEMO on made-up
 * sales, "est." on real sold prices (2026-11-30). A deal with no sold prices behind it says its figures are on the
 * person's own resale value, or, while they have entered none, that it needs one: no money figure but the price.
 * Pass the deal with its verdict as it reads today (lib/deal-scenarios.ts verdictsToday).
 *
 * `lead`: Home's "Continue where you left off" (larger, with its own Open button). Otherwise a row of a list.
 */
export function MiniDeal({ deal: d, lead = false }: { deal: DealSummary; lead?: boolean }) {
  const demo = isDemoProvider(d.provider);
  const untested = isUntestedProvider(d.provider);
  // No sold prices behind it: worked on the person's own resale value, or waiting for one.
  const own = isNoSalesProvider(d.provider);
  const waiting = own && d.verdict === NEEDS_RESALE;
  const standing = savedStanding(d);
  const tone = toneOf(standing);
  // No link behind it: Quick numbers, or photos run with no listing. The price is then the one the person entered.
  const listed = d.source !== null;
  const where = !listed ? "No listing link" : (hostName(d.source) ?? (d.source ? "pasted page" : "a listing without a link"));
  const marks = demo ? <DemoTag /> : untested ? <EstMark /> : null;
  const noOffer = d.maxOffer < 0;
  const size = lead ? "text-[22px] sm:text-[26px]" : "text-[17px] sm:text-[19px]";
  return (
    <Link
      href={`/app/deals/${d.id}`}
      data-mini-deal={d.verdict}
      data-mini-kind={demo ? "demo" : untested ? "real" : own ? (waiting ? "needs-resale" : "own") : "other"}
      className={`group block min-w-0 rounded-[14px] border bg-white transition-colors hover:border-ink-950 ${lead ? "border-ink-300 p-5 sm:p-6" : "border-ink-200 p-4 sm:p-5"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {waiting ? (
              <span className="inline-block whitespace-nowrap rounded-lg bg-[#eceee9] px-2 py-0.5 text-xs font-bold text-ink-950" data-mini-needs-resale>
                Needs your resale value
              </span>
            ) : (
              <VerdictBadge verdict={d.verdict as Verdict} size="sm" demo={demo} untested={untested} />
            )}
            {d.scenario && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#eceee9] px-2 py-1 text-[11px] font-bold text-ink-950" data-scenario-badge title="Your Deal Studio scenario opens with the deal; these are the analysis' numbers">
                <Icon name="sliders" className="h-3.5 w-3.5" />
                Scenario saved
              </span>
            )}
          </div>
          <h3 className={`mt-2 break-words font-bold leading-snug tracking-tight text-ink-900 ${lead ? "text-[20px] sm:text-[22px]" : "text-[16px]"}`}>{d.title}</h3>
          <p className="mt-0.5 text-xs text-ink-500">
            {where} · saved {shortDay(d.createdAt)}
          </p>
        </div>
        <span className={lead ? "btn-primary shrink-0" : "inline-flex shrink-0 items-center gap-1 text-sm font-bold text-ink-950 underline-offset-4 group-hover:underline"} data-mini-open>
          {lead ? "Open the deal" : "Open"} <Icon name="chevron-right" className="h-4 w-4" />
        </span>
      </div>
      <dl className={`mt-4 grid grid-cols-1 border-t border-ink-200 sm:grid-cols-3 ${lead ? "pt-1 sm:pt-0" : ""}`} data-mini-line>
        <div className="flex items-baseline justify-between gap-3 py-2.5 sm:block sm:py-4 sm:pr-4">
          <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-700">{listed ? "For sale at" : "Price you entered"}</dt>
          <dd className={`tabular font-bold tracking-[-0.04em] text-ink-950 sm:mt-1 ${size}`} data-mini-price>
            {money(d.askingPrice)}
          </dd>
        </div>
        {waiting ? (
          <div className="border-t border-ink-200 py-2.5 sm:col-span-2 sm:border-l sm:border-t-0 sm:py-4 sm:pl-4" data-mini-waiting>
            <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-700">Offer and profit</dt>
            <dd className="mt-1 text-sm leading-relaxed text-ink-700">No sold prices were found for this house. Open it and enter the resale value you expect, and the offer and the profit are worked out from it.</dd>
          </div>
        ) : (
          <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-ink-200 py-2.5 sm:block sm:border-l sm:border-t-0 sm:px-4 sm:py-4">
            <dt className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-700">Offer up to {marks}</dt>
            <dd className={`tabular font-bold tracking-[-0.04em] text-ink-950 sm:mt-1 ${size}`} data-mini-offer>
              {noOffer ? "None" : money(wholeOffer(d.maxOffer))}
            </dd>
            {noOffer && <dd className="basis-full text-right text-xs text-ink-500 sm:text-left">No price reaches the target</dd>}
          </div>
          <div className="flex items-start justify-between gap-3 border-t border-ink-200 py-2.5 sm:block sm:border-l sm:border-t-0 sm:py-4 sm:pl-4">
            <dt className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-ink-700">You make about {marks}</dt>
            <dd className="text-right sm:mt-1 sm:text-left">
              <span className={`tabular block font-bold tracking-[-0.04em] ${size} ${TONE[tone].text}`} data-mini-profit data-tone={tone}>
                {money(d.profit)}
              </span>
              <StandingChip standing={standing} className="mt-1" />
              {own && (
                <span className="mt-1 block text-xs text-ink-500" data-mini-own>
                  by your resale value
                </span>
              )}
            </dd>
          </div>
          </>
        )}
      </dl>
    </Link>
  );
}
