/**
 * This neighborhood (2026-12-01, the owner: "if a house is for sale at 600, keep the number so this location, with a
 * similar house in good condition renovated, can hold a maximum price, for example up to 750, so at the very beginning
 * the flipper sees his ceiling … and use the economic analysis, like saying we're in a declining market, a steady
 * market or an uptrend market, so the flipper understands that this app tracks the real estate condition").
 *
 * Two things, first on a result, and in one line on each Find deals home:
 *   the top price here for a home this size, renovated: where Find deals read the zip code's year of sold homes, the
 *     top tenth a square foot of those within a quarter of its size (lib/data/market-signals.ts zipCeiling), carried
 *     sealed with its market; else the analysis' own ceiling from the sold homes near it (lib/engine/ceiling.ts); else,
 *     with too few for one, the highest of the similar homes that sold near it, said as just that;
 *   the market's way (lib/engine/market-read.ts): Rising, Steady, Cooling or Declining, with every figure it rests on.
 * Nothing here asks for anything: it is what the search and the analysis already read.
 */
import type { Report } from "@/lib/engine/types";
import type { ListingMarket } from "@/lib/listing/listing-market";
import type { ZipSignals } from "@/lib/data/zip-stats";
import type { HomeMarket } from "@/lib/data/market-signals";
import { marketRead, WAY_WORDS, type MarketRead, type MarketWay } from "@/lib/engine/market-read";
import { againstTop, topPrice } from "@/lib/engine/neighborhood-top";
import { Icon, type IconName } from "@/components/ui/icon";
import { DemoTag, EstMark } from "@/components/ui/demo";
import { money } from "@/components/ui/format";

const WAY_LOOK: Record<MarketWay, { chip: string; icon: IconName }> = {
  rising: { chip: "bg-good-soft text-good", icon: "trend-up" },
  steady: { chip: "bg-ink-100 text-ink-900", icon: "arrow" },
  cooling: { chip: "bg-thin-soft text-thin", icon: "clock" },
  declining: { chip: "bg-bad-soft text-bad", icon: "trend-down" },
};

/** "about $720,000": a ceiling is a level, not a price to the dollar. */
export const aboutMoney = (n: number) => `about ${money(Math.round(n / 1_000) * 1_000)}`;

/** The market's way in a word, with its icon: the colour is never the only thing that says it. */
export function MarketChip({ read, className = "" }: { read: MarketRead; className?: string }) {
  const look = WAY_LOOK[read.way];
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold leading-tight ${look.chip} ${className}`} data-market-way={read.way} title={read.why}>
      <Icon name={look.icon} className="h-3.5 w-3.5" strokeWidth={2} />
      {WAY_WORDS[read.way]} market
    </span>
  );
}

const sqftWords = (n: number) => `${Math.round(n).toLocaleString("en-US")} sq ft`;

/**
 * The card, first on a result. `market`: the home's market carried from Find deals (kept only where sealed and fresh);
 * `zipMarket`: the zip code's statistics the analysis read; `resale`: the resale the deal is worked on.
 */
export function NeighborhoodCard({ report, market, zipMarket, resale, demo, untested }: { report: Report; market?: ListingMarket | null; zipMarket?: ZipSignals | null; resale: number; demo: boolean; untested: boolean }) {
  const label = zipMarket?.label ?? null;
  const top = topPrice({ carried: market, arv: report.arv, sqft: report.subject.sqft, label });
  const read = marketRead({ trend: market?.trend ?? null, zip: zipMarket ?? null, zipCode: market?.zip ?? zipMarket?.zip ?? null });
  const zip = market?.zip ?? zipMarket?.zip ?? (/^\d{5}$/.test(report.subject.submarket) ? report.subject.submarket : null);
  const mark = demo ? <DemoTag className="ml-1.5" /> : untested ? <EstMark className="ml-1.5" /> : null;
  const against = againstTop(resale, top);
  // Nothing known of either (Quick numbers on a person's own figures, a house with no sold homes and no statistics): no card.
  if (top.kind === "none" && !read) return null;
  return (
    <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" aria-label="This neighborhood" data-neighborhood>
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-500">
        This neighborhood
        <span className="ml-2 font-semibold normal-case tracking-normal text-ink-500">
          {[zip, label, report.subject.sqft > 0 ? `${sqftWords(report.subject.sqft)} home` : null].filter(Boolean).join(" · ")}
        </span>
      </p>
      <div className="mt-3 grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-8">
        <div className="min-w-0" data-ceiling-source={top.kind}>
          <p className="flex flex-wrap items-center text-sm font-semibold text-ink-700">
            {top.kind === "top-sale" ? "Highest similar sale nearby" : "Top price here for a renovated home this size"}
            {top.kind !== "none" && mark}
          </p>
          {top.kind !== "none" ? (
            <p className="tabular mt-1 text-[28px] font-bold leading-tight tracking-[-0.04em] text-ink-950" data-ceiling-value>
              {top.kind === "top-sale" ? money(top.value) : aboutMoney(top.value)}
            </p>
          ) : null}
          <p className="mt-1.5 text-xs leading-snug text-ink-500" data-ceiling-note>
            {top.note}
          </p>
          {against && (
            <p className="mt-2 text-sm leading-snug text-ink-900" data-ceiling-against>
              {against}
            </p>
          )}
        </div>
        <div className="min-w-0 border-t border-ink-100 pt-4 md:border-l md:border-t-0 md:pl-8 md:pt-0" data-market>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-700">
            Where the market is going
            {read && <MarketChip read={read} />}
          </p>
          {read ? (
            <>
              <p className="mt-1.5 text-sm text-ink-900" data-market-why>
                {read.why}
              </p>
              <ul className="mt-2 space-y-1 text-xs leading-snug text-ink-500" data-market-lines>
                {read.lines.map((l) => (
                  <li key={l.key} data-market-line={l.key}>
                    {l.text}
                  </li>
                ))}
              </ul>
              {!market?.trend && (
                <p className="mt-2 text-xs text-ink-500" data-market-more>
                  Opened from Find deals, a home also shows where its zip code&apos;s sold prices went over the year.
                </p>
              )}
            </>
          ) : (
            <p className="mt-1.5 text-sm text-ink-500" data-market-unknown>
              {demo ? "Demo numbers carry no market figures." : "Not enough market figures for its zip code to say which way prices are going."}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** One line on a Find deals home: the top price here for its size, and the market's way; nothing where neither is known. */
export function HereLine({ market, look = "card" }: { market?: HomeMarket; look?: "card" | "row" }) {
  if (!market) return null;
  const read = marketRead({ trend: market.trend, zip: market.zipMarket ?? null, zipCode: market.trend?.zip ?? market.zipMarket?.zip ?? null });
  const c = market.ceiling;
  if (!c && !read) return null;
  const title = [c ? `Top tenth of ${c.sales} sold homes of ${c.lo.toLocaleString("en-US")}–${sqftWords(c.hi)} in its zip code over the year: ${money(c.perSqft)} a sq ft.` : null, read?.why, ...(read?.lines.map((l) => l.text) ?? [])].filter(Boolean).join("\n");
  return (
    <p className={look === "card" ? "mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-700" : "mt-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 whitespace-normal text-xs text-ink-500"} title={title} data-finder-here>
      {c && (
        <span>
          Top here for its size: <strong className="tabular font-semibold text-ink-900" data-finder-here-top>{aboutMoney(c.value)}</strong>
        </span>
      )}
      {read && <MarketChip read={read} />}
    </p>
  );
}
