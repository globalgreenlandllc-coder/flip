"use client";

import { useState } from "react";
import Link from "next/link";
import type { Verdict } from "@/lib/engine/types";
import { NEEDS_RESALE, isDemoProvider, isNoSalesProvider, isUntestedProvider } from "@/lib/data/demo";
import { VerdictBadge } from "@/components/ui/verdict";
import { EstMark } from "@/components/ui/demo";
import { Icon } from "@/components/ui/icon";
import { hostName, moneyShort, shortDay } from "@/components/ui/format";
import { StandingChip, TONE } from "@/components/ui/tone";
import { dealStanding, toneOf, wholeOffer } from "@/lib/engine/deal-line";
import type { Stage, StageFacts } from "@/lib/deal-stages";
import { StageControl } from "@/components/deals/stage-control";

/** A saved deal as a list shows it: the summary columns only, never its full payload. */
export interface DealSummary {
  id: string;
  title: string;
  source: string | null;
  askingPrice: number;
  verdict: string;
  arv: number;
  maxOffer: number;
  profit: number;
  provider: string | null;
  createdAt: Date;
  /** The deal holds a Deal Studio scenario (the card's numbers stay the analysis'; the scenario opens with the deal). */
  scenario?: boolean;
  /** Where the deal is (lib/deal-stages.ts), and what was noted at its stages: the card's foot moves it. Absent: no stage shown. */
  stage?: Stage;
  facts?: StageFacts;
  /** The version of its stage and facts the page shows (a stale card is told, never written over). */
  version?: number;
  /** RenoFlip's signed address for the deal's first listing photo (lib/deal-covers.ts), or none. */
  cover?: string | null;
}

/** The deal's first listing photo, or, where there is none or it does not load, the quiet panel with a house. */
function Cover({ src }: { src: string | null | undefined }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <Icon name="home" className="absolute -bottom-3 -right-2 h-28 w-28 text-white/60 transition-transform duration-300 group-hover:scale-105" strokeWidth={1.2} />;
  // eslint-disable-next-line @next/next/no-img-element -- RenoFlip's own photo address, signed per person: not an optimisable static image.
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" data-card-cover />;
}

/**
 * A saved deal as a card: on top, the first listing photo its analysis read (through RenoFlip's signed photo address;
 * none: a quiet panel), with the verdict and the stage. A deal worked out on made-up sales says DEMO in its badge; one on real sold prices
 * carries "est." beside its two figures; one with no sold prices behind it says its figures are on the person's own
 * resale value, or, while they have entered none, that it needs one (no figure, no verdict: there is none to show).
 */
export function DealCard({ deal: d }: { deal: DealSummary }) {
  const demo = isDemoProvider(d.provider);
  const untested = isUntestedProvider(d.provider);
  // No sold prices behind it: worked on the person's own resale value, or waiting for one.
  const own = isNoSalesProvider(d.provider);
  const waiting = own && d.verdict === NEEDS_RESALE;
  // No link behind it: Quick numbers, or photos run with no listing — the card cannot tell them apart without the saved
  // result, so it says only what is true of both. A listing with no link (a pasted page) says so.
  // Where the deal stands, as on the deal itself (lib/engine/deal-line.ts). A card keeps neither the target nor the
  // downside figure: the target is made where the asking price is at or under the most to offer, and the saved verdict
  // tells the downside (TIGHT with the target made is the engine's "not on the downside").
  const standing = dealStanding({ profit: d.profit, purchasePrice: d.askingPrice, maxAllowableOffer: d.maxOffer, holdsOnDownside: d.verdict !== "TIGHT", verdict: d.verdict });
  const tone = toneOf(standing);
  const where = d.source === null ? "No listing link" : (hostName(d.source) ?? (d.source ? "pasted page" : "a listing without a link"));
  // The card is the link to the deal; the stage control sits in its own foot, outside the link (a button may not be
  // inside a link). The box clips nothing (the photo clips itself), so the stage's panel can open over the cards below;
  // while it is open the card is raised over the others (a hovered card is lifted, which makes it a layer of its own: the
  // next cards would otherwise be drawn over its panel and take its clicks), still under the top bar (z-30).
  return (
    <div className="group flex flex-col rounded-[14px] border border-ink-200 bg-white has-[[data-stage-panel]]:relative has-[[data-stage-panel]]:z-20 transition duration-200 hover:-translate-y-1 hover:shadow-[0_14px_30px_#153d3512] motion-reduce:transition-none motion-reduce:hover:translate-y-0" data-deal-card-box={d.stage ?? "saved"}>
    <Link
      href={`/app/deals/${d.id}`}
      data-deal-card={d.verdict}
      data-deal-kind={demo ? "demo" : untested ? "real" : own ? (waiting ? "needs-resale" : "own") : "other"}
      className="flex flex-1 flex-col"
    >
      <div className="relative h-36 overflow-hidden rounded-t-[13px] bg-gradient-to-br from-[#eef0ea] via-[#e3e7df] to-[#d7dcd6]">
        <Cover src={d.cover} />
        <div className="absolute left-3 top-3">
          {waiting ? (
            <span className="inline-block whitespace-nowrap rounded-lg bg-white/95 px-2 py-0.5 text-xs font-bold text-ink-950" data-card-needs-resale>
              Needs your resale value
            </span>
          ) : (
            <VerdictBadge verdict={d.verdict as Verdict} size="sm" demo={demo} untested={untested} />
          )}
        </div>
        {d.scenario && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-md bg-white/95 px-2 py-1 text-[11px] font-bold text-ink-950" data-scenario-badge title="Your Deal Studio scenario opens with the deal; the card shows the analysis' numbers">
            <Icon name="sliders" className="h-3.5 w-3.5" />
            Scenario saved
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2 text-[17px] font-bold leading-snug tracking-tight text-ink-900">{d.title}</h3>
        <p className="mt-1 truncate text-sm text-ink-500">{where}</p>
        {/* The design's shortlist card: the two numbers that decide, then the margin and the price as rows. */}
        {waiting ? (
          <div className="mt-auto border-t border-ink-200 pt-4" data-card-waiting>
            <p className="text-sm font-bold text-ink-950">No offer or profit yet</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-700">No sold prices were found for this house. Open it and enter the resale value you expect, and the offer and the profit are worked out from it.</p>
          </div>
        ) : (
          <div className="mt-auto grid grid-cols-2 gap-3 border-t border-ink-200 pt-4">
            <div>
              <p className="text-xs text-ink-500">
                Offer up to
                {untested && <EstMark className="ml-1" />}
              </p>
              <p className="tabular mt-1 text-xl font-bold tracking-tight text-ink-900">{d.maxOffer < 0 ? "None" : moneyShort(wholeOffer(d.maxOffer))}</p>
              {d.maxOffer < 0 && <p className="text-xs text-ink-500">No price reaches the target</p>}
            </div>
            <div>
              <p className="text-xs text-ink-500">
                Potential net profit
                {untested && <EstMark className="ml-1" />}
              </p>
              <p className={`tabular mt-1 text-xl font-bold tracking-tight ${TONE[tone].text}`} data-card-profit data-tone={tone}>{moneyShort(d.profit)}</p>
              <StandingChip standing={standing} className="mt-1" />
            </div>
            {own && (
              <p className="col-span-2 text-xs text-ink-500" data-card-own>
                On the resale value you entered: no sold prices were found for this house.
              </p>
            )}
          </div>
        )}
        <dl className="mt-3 divide-y divide-ink-200 border-t border-ink-200 text-sm">
          <div className="flex justify-between gap-3 py-2">
            <dt className="text-ink-500">Profit margin</dt>
            <dd className="tabular font-semibold text-ink-900">{!waiting && d.arv > 0 ? `${((d.profit / d.arv) * 100).toFixed(1)}%` : "—"}</dd>
          </div>
          <div className="flex justify-between gap-3 py-2">
            <dt className="text-ink-500">Asking price</dt>
            <dd className="tabular font-semibold text-ink-900">{moneyShort(d.askingPrice)}</dd>
          </div>
        </dl>
      </div>
      <div className="flex items-center justify-between border-t border-ink-200 px-5 py-3 text-xs">
        <span className="text-ink-500">Saved {shortDay(d.createdAt)}</span>
        <span className="inline-flex items-center gap-1 font-semibold text-ink-950">
          Open analysis <Icon name="chevron-right" className="h-3.5 w-3.5" />
        </span>
      </div>
    </Link>
    {d.stage && (
      <div className="flex items-center justify-between gap-2 rounded-b-[13px] border-t border-ink-200 bg-[#fafbf8] px-5 py-2.5" data-card-stage>
        <span className="text-xs text-ink-500">Stage</span>
        <StageControl dealId={d.id} stage={d.stage} facts={d.facts ?? {}} version={d.version ?? 0} place="card" />
      </div>
    )}
    </div>
  );
}
