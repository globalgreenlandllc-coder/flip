"use client";

import { useState } from "react";
import type { Report } from "@/lib/engine/types";
import type { DataSource } from "@/lib/data/house-data";
import { compsFacts, compsSentence } from "@/lib/engine/comps-summary";
import { OWN_RESALE_BOUNDS } from "@/lib/engine/own-resale";
import { NO_SALES_NOTE } from "@/lib/data/demo";
import { AREA_TIME_ZONE } from "@/lib/area";
import { DemoTag, EstMark } from "@/components/ui/demo";
import { ConfidenceMark } from "./confidence";
import { Icon } from "@/components/ui/icon";
import { money } from "@/components/ui/format";

const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: iso.length === 10 ? "UTC" : AREA_TIME_ZONE });
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${money(Math.abs(n))}`;

/**
 * The comparable sales, right under the deal (2026-11-30, the owner: "dont see comps that use to be there for user to
 * see"): they were only in the second tab, far down the page. One sentence says how many sold homes the resale rests
 * on, how near and how recent, and what they sold for; the three nearest follow, each with what it sold for and what
 * it comes to once adjusted to this house; a button opens the full list. Everything is the result's own comps, the
 * ones the tab lists. Every honesty mark the tab has is here too: low confidence and why, a search that read only a
 * part of what matched or could not go wider, and when the sold homes were read; on made-up sales, DEMO.
 */
export function CompsSummary({ report, careful, resale, data, demo, untested = false, onSeeAll }: { report: Report; /** The deal is worked from the low end of the range (weak comparable sales). */ careful?: Report["deal"]["careful"]; /** The resale the deal shown is worked on. */ resale?: number; data?: DataSource; demo: boolean; untested?: boolean; onSeeAll: () => void }) {
  const f = compsFacts(report.arv);
  if (!f) return null;
  const search = data?.search;
  return (
    <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-comps-summary data-comps-summary-count={f.count} aria-labelledby="comps-summary-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="kicker text-ink-500">Comparable sales</p>
          <h3 id="comps-summary-title" className="mt-2 text-[19px] font-bold tracking-[-0.03em] text-ink-950">
            {f.real ? "The sold homes behind the resale value." : "The comps behind the resale value."}
            {demo && <DemoTag className="ml-2 align-middle" />}
          </h3>
        </div>
        <button type="button" className="btn-secondary shrink-0 text-sm print:hidden" onClick={onSeeAll} data-comps-see-all>
          See all {f.count} comparable sale{f.count === 1 ? "" : "s"}
          <Icon name="chevron-right" className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-2 max-w-4xl text-sm leading-relaxed text-ink-700" data-comps-sentence>
        {demo ? "On made-up demo sales: " : ""}
        {demo ? compsSentence(f).replace(/^The/, "the") : compsSentence(f)}
      </p>
      {/* How solid that makes the resale value: the level, the one reason, the range (2026-11-30). */}
      <ConfidenceMark arv={report.arv} careful={careful} resale={resale} className="mt-3" />
      <ul className="mt-4 grid gap-3 md:grid-cols-3" data-comps-closest>
        {f.closest.map((c) => (
          <li key={c.sale.id} className="min-w-0 rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4" data-comp-top={c.sale.id}>
            <p className="truncate text-sm font-bold text-ink-950" data-comp-top-name title={c.sale.address ?? undefined}>
              {c.sale.address ?? (f.real ? "Address not given" : "A demo sale")}
            </p>
            <p className="mt-0.5 text-xs text-ink-500">
              <span data-comp-top-distance>{c.distanceMiles.toFixed(2)} mi away</span> · {f.real ? <span data-comp-top-date>sold {day(c.sale.saleDate)}</span> : <span>{c.monthsAgo.toFixed(1)} months ago</span>}
            </p>
            <p className="tabular mt-2 text-xl font-bold tracking-tight text-ink-950" data-comp-top-price>
              {money(c.sale.price)}
            </p>
            <p className="text-xs text-ink-700">
              {c.sale.sqft.toLocaleString("en-US")} sqft · {money(c.sale.price / c.sale.sqft)}/sqft{!f.real && c.sale.condition !== "unknown" ? ` · ${c.sale.condition}` : ""}
            </p>
            <p className="mt-2 border-t border-ink-200 pt-2 text-xs text-ink-700">
              Adjusted to this house{untested && !demo ? <EstMark className="ml-1" /> : null}: <span className="tabular font-semibold text-ink-950" data-comp-top-adjusted>{money(c.adjustedPrice)}</span>
              {Math.abs(c.netAdjustment) >= 0.5 ? ` (${signed(c.netAdjustment)})` : ""}
            </p>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1 text-xs leading-relaxed text-ink-500" data-comps-summary-marks>
        <p>
          The three nearest of {f.count}. {f.real ? "Public records do not say what condition a home sold in, so none is adjusted for it (and the confidence is Medium at most)." : ""}
        </p>
        {search && (
          <p data-comps-summary-search>
            {search.sampled
              ? typeof search.wholeWithinMiles === "number"
                ? `More homes matched than can be read at once: every one within ${search.wholeWithinMiles} mile${search.wholeWithinMiles === 1 ? "" : "s"} was read, and a part of those further out. `
                : "More homes matched than can be read at once: these are a part of them, and may not include the nearest. "
              : ""}
            {search.stoppedEarly ? "The search could not be taken wider this time. " : ""}
            The sold homes were read on {day(search.readAt)}.
          </p>
        )}
      </div>
    </section>
  );
}

/** What a typed field reads as dollars, or null when it does not read as a number. */
function readDollars(text: string): number | null {
  const n = Number(text.replace(/[$,\s]/g, ""));
  return text.trim() !== "" && Number.isFinite(n) ? n : null;
}

/**
 * Where the comparable sales would be, on a result that has none (2026-11-30): it says that there are none and why, and
 * holds the one field the rest of the math waits for, the resale value the person expects after the work. The number
 * is theirs: it is taken as typed (held to a sane range), called "your resale value" wherever it is used, and nothing
 * worked from it is ever a GO. `saving`: a saved deal keeps the number on the server (app/app/deals/actions.ts).
 */
export function OwnResaleCard({ resale, why, quick = false, onSet, saving }: { resale: number | null; why?: string; quick?: boolean; onSet: (value: number) => void; saving?: { status: "idle" | "saving" | "saved" | "error"; message?: string } }) {
  // What is being typed, kept with the number it was typed over: once that number changes (it was set, here or from
  // outside), the field shows the number in force again.
  const [typing, setTyping] = useState<{ over: number | null; text: string } | null>(null);
  const draft = typing && typing.over === resale ? typing.text : resale === null ? "" : Math.round(resale).toLocaleString("en-US");
  const setDraft = (text: string) => setTyping({ over: resale, text });
  const typed = readDollars(draft);
  const inRange = typed !== null && typed >= OWN_RESALE_BOUNDS.min && typed <= OWN_RESALE_BOUNDS.max;
  const same = typed !== null && resale !== null && Math.abs(typed - resale) < 0.5;
  const problem = draft.trim() === "" ? null : typed === null ? "That does not read as a number." : !inRange ? `Enter a value between ${money(OWN_RESALE_BOUNDS.min)} and ${money(OWN_RESALE_BOUNDS.max)}.` : null;
  return (
    <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-own-resale data-own-resale-state={resale === null ? "pending" : "worked"} aria-labelledby="own-resale-title">
      <p className="kicker text-ink-500">{quick ? "Your resale value" : "Comparable sales"}</p>
      <h3 id="own-resale-title" className="mt-2 text-[19px] font-bold tracking-[-0.03em] text-ink-950">
        {quick ? "The resale value is yours." : `${NO_SALES_NOTE.comps}.`}
      </h3>
      {!quick && (
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-700" data-own-resale-why>
          {why ?? "No sold prices could be found for it."} So RenoFlip has not estimated what it would sell for, and shows no made-up sales in their place.
        </p>
      )}
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (inRange && typed !== null && !same) onSet(Math.round(typed));
        }}
      >
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <label htmlFor="own-resale" className="mb-1.5 block text-sm font-bold text-ink-900">
            Resale value after the work
          </label>
          <div className="studio-field flex items-center rounded-[10px] border border-[#dde0dc] bg-white">
            <span className="pl-3 text-sm text-ink-500">$</span>
            <input
              id="own-resale"
              inputMode="numeric"
              autoComplete="off"
              placeholder="What you expect it to sell for"
              aria-describedby={problem ? "own-resale-problem" : "own-resale-hint"}
              aria-invalid={problem ? true : undefined}
              className="w-full min-w-0 bg-transparent px-3 py-2.5 text-[18px] font-bold text-ink-950 tabular placeholder:text-sm placeholder:font-normal placeholder:text-ink-500"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
        </div>
        <button type="submit" className="btn-accent text-sm" disabled={!inRange || same || saving?.status === "saving"} data-own-resale-set>
          {saving?.status === "saving" ? "Saving…" : resale === null ? "Work out the deal" : "Update the deal"}
        </button>
      </form>
      {problem ? (
        <p id="own-resale-problem" className="mt-2 text-xs font-semibold text-bad" role="alert" data-own-resale-problem>
          {problem}
        </p>
      ) : (
        <p id="own-resale-hint" className="mt-2 max-w-3xl text-xs leading-relaxed text-ink-500" data-own-resale-hint>
          It is your number: nothing here checks it, and no result on it is a GO. Before you offer, look up recent sales of renovated homes like this one nearby, or ask an agent.
          {resale !== null ? " Changing the work does not change it: update it yourself if another scope would sell for another price." : ""}
        </p>
      )}
      {saving?.status === "error" && (
        <p className="mt-2 text-xs font-semibold text-bad" role="alert" data-own-resale-error>
          {saving.message ?? "Could not save the resale value just now. Try again."}
        </p>
      )}
      {saving?.status === "saved" && (
        <p className="mt-2 text-xs text-ink-700" role="status" data-own-resale-saved>
          Saved with the deal.
        </p>
      )}
    </section>
  );
}

export type SectionKey = "deal" | "comps" | "plan" | "rooms" | "overview" | "risk";

export const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: "deal", label: "Deal" },
  { key: "comps", label: "Comps" },
  { key: "plan", label: "Renovation" },
  { key: "rooms", label: "Rooms & pictures" },
  { key: "overview", label: "Deal math" },
  { key: "risk", label: "Checks" },
];

/**
 * The parts of a result, as a bar that stays in view under the workspace's header while the page scrolls (2026-11-30):
 * Deal · Comps · Renovation · Rooms & pictures · Deal math · Checks. Four of them are the result's own tabs (it opens
 * the tab and goes to it: the tabs stay the one system, this is a second way to reach them); Deal and Rooms are parts
 * of the page above the tabs. The current one is marked. On a phone it is one row that scrolls sideways inside the
 * screen. Not printed.
 */
export function SectionBar({ current, onGo }: { current: SectionKey; onGo: (key: SectionKey) => void }) {
  return (
    <nav aria-label="Parts of this result" className="sticky top-16 z-20 -mx-4 border-b border-ink-200 bg-canvas px-4 sm:-mx-8 sm:px-8 lg:top-[72px] lg:-mx-11 lg:px-11 print:hidden" data-section-bar>
      <ul className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:none]">
        {SECTIONS.map((s) => (
          <li key={s.key} className="shrink-0">
            <button
              type="button"
              onClick={() => onGo(s.key)}
              aria-current={current === s.key ? "true" : undefined}
              data-section={s.key}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors ${current === s.key ? "bg-ink-950 font-bold text-white" : "font-medium text-ink-700 hover:bg-ink-100 hover:text-ink-950"}`}
            >
              {s.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
