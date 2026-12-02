"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { PriceList } from "@/lib/engine/prices";
import { HOUSE_BOUNDS, PRESETS, START_HOUSE, estimate, optionalJobs, presetOf, presetScopes, presetWords, type PresetId, type Scope, type Scopes } from "@/lib/public/estimator";
import { CONFIDENCE_WORDS } from "@/lib/pricing/words";
import { Choice, NumberField } from "@/components/public/number-field";

/*
 * The public renovation estimator (/renovation-cost-estimator, 2026-12-02): a house's size and bathrooms, and for each
 * of its twelve parts a level of work the visitor picks, priced in the browser from the price list the server hands in
 * (the list in force, the one a full analysis prices from). Every figure is lib/public/estimator.ts on
 * lib/engine/prices.ts: nothing here is typed, and nothing is asked of a server, an AI or a data provider.
 *
 * It says what each price is: a typical price with its range and how far it can be trusted (Sourced, Rough, A guess:
 * lib/pricing/words.ts), sized as the line says. It never calls a figure a quote. The jobs photos cannot show are
 * listed with their prices and are not in the total. `reserve`: the share the deal math adds to a renovation
 * (lib/engine/money.ts TYPICAL_MONEY), shown so the figure taken to the flip calculator is understood there.
 */

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number, digits = 0) => `${+(n * 100).toFixed(digits)}%`;
const SCOPE_WORDS: Record<Scope, string> = { leave: "Leave", refresh: "Refresh", replace: "Replace" };
const MARK: Record<keyof typeof CONFIDENCE_WORDS, string> = { good: "border-[#3f6b4d] text-[#8fe0ad]", rough: "border-[#5b4a2e] text-[#f3c77b]", guess: "border-[#6b3f38] text-[#ff9c8a]" };

export function RenoEstimator({ list, reserve }: { list: PriceList; reserve: number }) {
  const [house, setHouse] = useState<{ sqft: number; baths: number }>({ ...START_HOUSE });
  const [scopes, setScopes] = useState<Scopes>(() => presetScopes("medium"));
  const e = useMemo(() => estimate(list, house, scopes), [list, house, scopes]);
  const extras = useMemo(() => optionalJobs(list, house, scopes), [list, house, scopes]);
  const preset = presetOf(scopes);
  const whole = Math.round(e.likely);

  return (
    <div data-reno-estimator>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-12">
        <div className="min-w-0">
          {/* The house, and a starting point. */}
          <form className="rounded-[16px] border border-[#2c362d] bg-[#161c17] p-5 sm:p-7" onSubmit={(ev) => ev.preventDefault()} aria-label="The house" data-est-form>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">The house</h2>
            <div className="mt-5 grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
              <NumberField hook="sqft" label="Living area, sq ft" kind="count" value={house.sqft} min={HOUSE_BOUNDS.sqft.min} max={HOUSE_BOUNDS.sqft.max} onChange={(n) => setHouse((h) => ({ ...h, sqft: n }))} hint="Floors, paint, windows, roof and siding are sized from it" />
              <NumberField hook="baths" label="Bathrooms" kind="count" value={house.baths} min={HOUSE_BOUNDS.baths.min} max={HOUSE_BOUNDS.baths.max} onChange={(n) => setHouse((h) => ({ ...h, baths: n }))} hint="Each is priced as one job" />
            </div>
            <div className="mt-5">
              <Choice<PresetId | "own"> label="Start from" hook="preset" value={preset ?? "own"} onChange={(id) => id !== "own" && setScopes(presetScopes(id))} options={[...PRESETS.map((p) => ({ id: p.id, label: p.name })), ...(preset === null ? [{ id: "own" as const, label: "Your own" }] : [])]} />
              <p className="mt-2 text-xs leading-relaxed text-[#8f988f]" data-est-preset-words>
                {preset ? `${PRESETS.find((p) => p.id === preset)!.name}: ${presetWords(preset)}.` : "Your own choice of work, part by part."} A starting point, not a reading of any house: change any part below.
              </p>
            </div>
          </form>

          {/* The twelve parts. */}
          <h2 className="mt-8 text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">The work, part by part</h2>
          <ul className="mt-4 divide-y divide-[#2c362d] rounded-[16px] border border-[#2c362d] bg-[#161c17]" data-est-parts>
            {e.lines.map((l) => (
              <li key={l.key} className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-5" data-est-part={l.key} data-est-scope={l.scope}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="text-[15px] font-semibold text-[#f3f3ed]">{l.part}</h3>
                    {l.confidence && (
                      <span className={`rounded-[4px] border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${MARK[l.confidence]}`} data-est-confidence={l.confidence}>
                        {CONFIDENCE_WORDS[l.confidence]}
                      </span>
                    )}
                    {/* A price RenoFlip has corrected, or the region factor has moved, is no longer the figure a mark was given to. */}
                    {l.corrected && l.scope !== "leave" && (
                      <span className="rounded-[4px] border border-[#46524a] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#c9d2c7]" data-est-corrected>
                        RenoFlip&apos;s own figure
                      </span>
                    )}
                  </div>
                  {l.scope === "leave" ? (
                    <p className="mt-1 text-xs text-[#8f988f]">Left as it is: nothing counted.</p>
                  ) : (
                    <>
                      <p className="mt-1 text-[13px] leading-snug text-[#c9cec6]">{l.what}</p>
                      <p className="mt-1 text-xs leading-snug text-[#8f988f]">
                        {l.how} Typical range {money(l.low)} to {money(l.high)}.
                      </p>
                    </>
                  )}
                </div>
                <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-2">
                  <div className="grid grid-cols-3 gap-1 rounded-[10px] border border-[#2f3a31] bg-[#121914] p-1" role="group" aria-label={`${l.part}: the work`}>
                    {(["leave", "refresh", "replace"] as Scope[]).map((s) => {
                      const on = l.scope === s;
                      return (
                        <button key={s} type="button" aria-pressed={on} onClick={() => setScopes((x) => ({ ...x, [l.key]: s }))} className={`min-h-10 rounded-[8px] px-2.5 text-[12px] font-semibold motion-safe:transition-colors ${on ? "bg-[#33473a] text-white" : "text-[#aeb7aa] hover:text-white"}`} data-est-choose={`${l.key}:${s}`}>
                          {SCOPE_WORDS[s]}
                        </button>
                      );
                    })}
                  </div>
                  <p className={`tabular text-[17px] font-semibold ${l.scope === "leave" ? "text-[#6b766b]" : "text-[#f3f3ed]"}`} data-est-cost>
                    {money(l.likely)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* What it comes to. */}
        <div className="min-w-0 lg:sticky lg:top-6 lg:self-start" data-est-result>
          {/* One sentence for a screen reader when the estimate changes, in place of every figure in the panel being read out. */}
          <p className="sr-only" aria-live="polite" aria-atomic="true" data-est-said>
            {whole > 0 ? `Estimated renovation ${money(whole)}, typical range ${money(e.low)} to ${money(e.high)}.` : "Nothing is chosen: the estimate is $0."}
          </p>
          <div className="rounded-[16px] border border-[#2c362d] bg-[#172019] p-5 sm:p-7">
            <p className="text-xs text-[#aeb7aa]">Estimated renovation · typical prices</p>
            <p className="tabular mt-2 text-[44px] font-semibold leading-none tracking-[-0.05em] text-[#f3f3ed] sm:text-[52px]" data-est-total>
              {money(whole)}
            </p>
            <p className="mt-2 text-sm text-[#c9cec6]" data-est-range>
              Typical range {money(e.low)} to {money(e.high)}
            </p>
            <dl className="mt-5 divide-y divide-[#2c362d] border-y border-[#2c362d] text-sm">
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[#c9cec6]">For each sq ft of living area</dt>
                <dd className="tabular font-semibold text-[#e5e7e0]" data-est-psf>
                  {e.likely > 0 ? `$${e.perSqft.toFixed(0)}` : "—"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[#c9cec6]">
                  Of which labor
                  <span className="block text-xs text-[#8f988f]">what your own crew&apos;s prices would move</span>
                </dt>
                <dd className="tabular text-right font-semibold text-[#e5e7e0]" data-est-labor>
                  {e.likely > 0 ? `${money(e.labor)} · ${pct(e.labor / e.likely)}` : "—"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <dt className="text-[#c9cec6]">
                  With a {pct(reserve)} reserve
                  <span className="block text-xs text-[#8f988f]">what the deal math counts</span>
                </dt>
                <dd className="tabular font-semibold text-[#e5e7e0]" data-est-reserve>
                  {money(whole * (1 + reserve))}
                </dd>
              </div>
            </dl>
            {whole > 0 ? (
              <Link href={`/house-flipping-calculator?renovation=${whole}`} className="btn-accent mt-5 min-h-[50px] w-full justify-center rounded-[7px] px-5" data-est-to-calculator>
                Use {money(whole)} in the flip calculator
              </Link>
            ) : (
              // Nothing chosen: there is no figure to take anywhere, and a link that looks off but still opens would be a trap.
              <p className="mt-5 flex min-h-[50px] items-center justify-center rounded-[7px] border border-[#3a443b] px-5 text-center text-sm text-[#8f988f]" data-est-no-total>
                Choose some work to take a total to the flip calculator
              </p>
            )}
            <p className="mt-3 text-xs leading-relaxed text-[#8f988f]">The calculator adds the reserve itself, so the figure it is handed is the one above, without it.</p>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[#8f988f]">
            A modeled estimate from typical prices, not a quote for any house. A contractor who has walked the house will give you a different number, and theirs is the one to plan on.
          </p>
        </div>
      </div>

      {/* The jobs photos cannot show. */}
      <div className="mt-10">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#f3f3ed]">Jobs no photo shows</h2>
        <p className="mt-2 max-w-[720px] text-sm leading-relaxed text-[#aeb7aa]">
          Not in the total above. Each is a typical price for this house; whether a house needs one is found on site, not in pictures. A job that is the same work as a part you have set to Replace (a new panel, a repipe, a new furnace) is
          already in the total and is left off this list.
        </p>
        <ul className="mt-4 grid grid-cols-1 gap-x-8 gap-y-0 rounded-[14px] border border-[#2c362d] bg-[#161c17] px-5 py-2 sm:grid-cols-2" data-est-extras>
          {extras.map((x) => (
            <li key={x.id} className="flex items-baseline justify-between gap-4 border-b border-[#2c362d] py-3 text-sm last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0">
              <span className="min-w-0">
                <span className="block text-[#f3f3ed]">{x.label}</span>
                <span className="block text-xs text-[#8f988f]">
                  {money(x.low)} to {money(x.high)}
                </span>
              </span>
              <span className="tabular shrink-0 font-semibold text-[#e5e7e0]">{money(x.cost)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
