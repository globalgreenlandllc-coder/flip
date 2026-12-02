"use client";

/**
 * The three setups side by side (Find deals → Compare, 2026-12-02, the owner: one ZIP code, three budgets, "without
 * paying for every recalculation"). Each column is one setup's own list of homes in a few figures
 * (lib/finder/compare.ts): what it looked for, how many homes its price range holds and how they stand, and its most
 * promising home. Every figure is the one the setup's own list shows; "Show its homes" opens that list.
 *
 * On a phone the three stand one under the other; from a tablet up, side by side.
 */
import { EstMark } from "@/components/ui/demo";
import { StandingChip, TONE } from "@/components/ui/tone";
import { screenStanding, toneOf, wholeOffer } from "@/lib/engine/deal-line";
import type { DealSearch, DealSearchAnswer } from "@/lib/data/deal-finder";
import { readAtOf, summarize } from "@/lib/finder/compare";
import { money, readWhen } from "./shared";

type Answer = DealSearchAnswer & { search: DealSearch };

export function CompareSetups({ rows, zips, doorOn, onShow }: { rows: { slot: number; name: string; answer: Answer | null }[]; /** The ZIP codes compared, in words. */ zips: string; /** ZIP codes are on sale to this person: said once that comparing charges nothing. */ doorOn: boolean; onShow: (slot: number) => void }) {
  // "The same homes" only where it is so: every setup of one kind of home, worked out from one read (the review of
  // 2026-12-02). Setups of different kinds are different homes, each read by itself: each column then says its own.
  const reads = rows.map((r) => (r.answer ? readAtOf(r.answer) : null));
  const oneRead = rows.every((r) => r.answer !== null) && new Set(rows.map((r) => r.answer?.search.propertyType)).size === 1 && reads[0] !== null && reads.every((t) => t === reads[0]);
  return (
    <section className="space-y-4" aria-label="Your setups compared" data-finder-compare-view>
      <div className="max-w-3xl">
        <h2 className="text-[22px] font-bold leading-tight tracking-[-0.03em] text-ink-950 sm:text-[24px]">Your setups, side by side</h2>
        <p className="mt-1 text-sm text-ink-700" data-finder-compare-line>
          {oneRead ? "The same homes" : "Homes"} for sale in {zips}, looked at {rows.length === 3 ? "three" : rows.length} ways.
          {oneRead && reads[0] ? ` Homes for sale as read ${readWhen(reads[0])}.` : ""}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          {doorOn ? "While a ZIP code is open to you, changing a setup or comparing never charges it again. " : ""}
          A first look from real sold prices, not a verdict: check a home with a Full analysis before you offer.
        </p>
      </div>
      <ul className="grid gap-4 md:grid-cols-3">
        {rows.map(({ slot, name, answer }) => {
          const sum = answer ? summarize(answer) : null;
          const best = sum?.best ?? null;
          const standing = best && answer ? screenStanding(best.screen, best.home.listing.price, answer.search.targetProfit) : null;
          return (
            <li key={slot} className="flex min-w-0 flex-col rounded-[16px] border border-ink-200 bg-white p-5" data-finder-compare-setup={slot}>
              <h3 className="break-words text-[17px] font-bold leading-snug tracking-[-0.02em] text-ink-950" data-finder-compare-name>
                {name}
              </h3>
              {answer && (
                <p className="mt-1 text-xs leading-relaxed text-ink-500" data-finder-compare-what>
                  {money(answer.search.price[0])} to {money(answer.search.price[1])} · {answer.search.repair} repair · {money(answer.search.targetProfit)} profit wanted · {answer.search.propertyType}
                </p>
              )}
              {answer && !oneRead && reads[slot] && (
                <p className="mt-0.5 text-xs text-ink-500" data-finder-compare-read>
                  Homes for sale as read {readWhen(reads[slot])}
                </p>
              )}
              {!answer || !sum ? (
                <p className="mt-4 text-sm text-ink-700">Not worked out yet.</p>
              ) : !sum.read ? (
                <p className="mt-4 text-sm leading-relaxed text-ink-700" data-finder-compare-unread>
                  {sum.messages[0] ?? "Its ZIP codes could not be read this time."}
                </p>
              ) : (
                <>
                  <dl className="mt-4 divide-y divide-ink-100 border-y border-ink-100 text-sm">
                    <Line label="Homes in this price range" attr="data-finder-compare-homes">
                      {sum.inRange.toLocaleString("en-US")}
                    </Line>
                    <Line label="Hot" attr="data-finder-compare-hot" className={sum.hot > 0 ? "text-orange-700" : ""}>
                      {sum.hot.toLocaleString("en-US")}
                    </Line>
                    <Line label="To check the comps" attr="data-finder-compare-check">
                      {sum.check.toLocaleString("en-US")}
                    </Line>
                    <Line label="Warm" attr="data-finder-compare-warm">
                      {sum.warm.toLocaleString("en-US")}
                    </Line>
                  </dl>
                  {sum.messages.length > 0 && (
                    <p className="mt-2 text-xs leading-relaxed text-thin" data-finder-compare-part>
                      Not all of it: {sum.messages.join(" ")}
                    </p>
                  )}
                  <div className="mt-4" data-finder-compare-best>
                    <p className="text-xs font-semibold text-ink-500">Most promising home</p>
                    {best ? (
                      <>
                        <p className="mt-1 break-words text-sm font-semibold leading-snug text-ink-950">{best.home.listing.address}</p>
                        <div className={`mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 ${standing ? TONE[toneOf(standing)].text : ""}`}>
                          <span className="tabular text-[22px] font-bold leading-none tracking-[-0.04em]" data-finder-compare-profit>
                            {best.screen.profit !== null ? money(best.screen.profit) : "—"}
                          </span>
                          {standing && <StandingChip standing={standing} />}
                        </div>
                        <p className="mt-1 text-xs text-ink-500">
                          Profit at asking <EstMark className="ml-0.5" />, after a {answer.search.repair} repair and every cost of the deal
                        </p>
                        <dl className="mt-3 divide-y divide-ink-100 border-y border-ink-100 text-sm">
                          <Line label="Asking">{money(best.home.listing.price)}</Line>
                          <Line label={`Repair (${answer.search.repair})`}>{best.screen.arv ? money(best.screen.rehab.likely) : "—"}</Line>
                          <Line label="Most to pay">{best.screen.maxOffer === null ? "—" : best.screen.maxOffer < 0 ? "None" : money(wholeOffer(best.screen.maxOffer))}</Line>
                        </dl>
                      </>
                    ) : (
                      <p className="mt-1 text-sm leading-relaxed text-ink-700">{sum.inRange === 0 ? "Nothing is for sale in this price range right now." : "No home in this price range leaves a profit at its asking price."}</p>
                    )}
                  </div>
                </>
              )}
              <div className="mt-auto pt-4">
                <button type="button" className="btn-secondary w-full" onClick={() => onShow(slot)} data-finder-compare-show={slot}>
                  {answer ? "Show its homes" : "Open this setup"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Line({ label, children, attr, className = "" }: { label: string; children: React.ReactNode; attr?: string; className?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="text-ink-500">{label}</dt>
      <dd className={`tabular text-right font-semibold ${className || "text-ink-950"}`} {...(attr ? { [attr]: "" } : {})}>
        {children}
      </dd>
    </div>
  );
}
