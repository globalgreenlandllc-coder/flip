import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { TYPICAL_MONEY } from "@/lib/engine/money";
import { BASEMENT_SQFT, BATHS_WHEN_UNKNOWN, ROOF_FACTOR, SIDING_FACTOR, SQFT_PER_WINDOW, type PriceList } from "@/lib/engine/prices";
import { planSettings } from "@/lib/plans/store";
import { prices } from "@/lib/pricing/prisma-price-db";
import { CONFIDENCE_WORDS, listDay, pricesWords } from "@/lib/pricing/words";
import { withReturn } from "@/lib/auth/return-to";
import { PRESETS, START_HOUSE, estimate, presetScopes, presetWords } from "@/lib/public/estimator";
import { flipCalc, startInput } from "@/lib/public/flip-calc";
import { METHOD } from "@/lib/public/method";
import { isPublished, pageMetadata, publicTitle } from "@/lib/seo/site";
import { breadcrumbNode, graph } from "@/lib/seo/json-ld";
import { JsonLd } from "@/components/seo/json-ld";
import { RenoEstimator } from "@/components/public/reno-estimator";
import { PublicFrame, WRAP } from "@/components/public/public-frame";

/*
 * /renovation-cost-estimator: a working renovation estimator anyone can use without an account (2026-12-02, the
 * owner's SEO brief). A visitor gives a house's living area and bathrooms and picks a level of work for each of its
 * twelve parts; the page prices it from RenoFlip's price list as it stands now (lib/pricing: the researched values with
 * the owner's corrections), by the list's own function (lib/public/estimator.ts on lib/engine/prices.ts), in the browser.
 *
 * It is the price list, opened up. It reads no photo: which level each part needs is the visitor's to say, and that
 * choice is what a full analysis makes from a listing's photos. So the page gives away arithmetic, not an analysis.
 *
 * The words keep to what the list knows (lib/pricing/words.ts): typical prices for its region, picked from ranges, each
 * marked for how far it can be trusted; never a quote, never "local prices for your area". No price per square foot is
 * claimed as a rule: the figure shown is this estimate's own total over this house's area.
 *
 * The list handed to the page as its data has its source notes blanked (they are the admin page's, and long): the
 * prices, ranges, labor shares and marks only. That keeps them out of the page's own data, nothing more: the researched
 * rows, notes included, are part of the app's code (lib/engine/prices.ts), which the browser loads to do the pricing.
 * A mark of confidence is shown only for a price that is still the researched one (lib/public/estimator.ts `corrected`).
 */

const PATH = "/renovation-cost-estimator";
const TITLE = publicTitle("Renovation Cost Estimator: Price a Flip's Work Job by Job");
const DESCRIPTION = "A free renovation cost estimator for house flips. Give the living area and bathrooms, choose a refresh or a replacement for each part of the house, and see a typical cost and range for every job. No account needed.";

export const metadata: Metadata = pageMetadata(PATH, { title: TITLE, description: DESCRIPTION });

const H2 = "text-balance text-[26px] font-medium leading-[1.12] tracking-[-0.04em] text-[#f3f3ed] sm:text-[32px]";
const BODY = "text-[15px] leading-relaxed text-[#c9cec6] sm:text-[16px]";
const EYEBROW = "text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa] sm:text-[12px]";
const LINK = "font-medium text-[#ffbe95] underline underline-offset-2 hover:text-white";

const usd = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const pct = (n: number, digits = 0) => `${+(n * 100).toFixed(digits)}%`;

/** The list as the page's data: every price, range, labor share and mark; the admin page's source notes blanked. */
const forBrowser = (list: PriceList): PriceList => ({ ...list, rows: list.rows.map((r) => ({ ...r, source: "" })) });

export default async function RenovationEstimatorPage() {
  if (!isPublished(PATH)) notFound();
  const [{ userId }, plans, list] = await Promise.all([auth(), planSettings(), prices.current()]);
  const signedIn = Boolean(userId);
  const asOf = new Date().toISOString().slice(0, 10);
  const into = (path: "/app/analyze") => (signedIn ? path : withReturn("/sign-up", path));
  const startLabel = signedIn ? "Analyze a house" : plans.free.first > 0 ? "Analyze one listing free" : "Create an account";
  const reserve = TYPICAL_MONEY.reserve;

  // The three starting points on the estimator's own house, and what each does to the calculator's example.
  const levels = PRESETS.map((p) => {
    const e = estimate(list, START_HOUSE, presetScopes(p.id));
    const deal = flipCalc({ ...startInput(), rehab: Math.round(e.likely) }, asOf);
    return { ...p, words: presetWords(p.id), cost: e.likely, low: e.low, high: e.high, profit: deal.live.deal.profit, offer: deal.offer };
  });
  const stamp = estimate(list, START_HOUSE, presetScopes("medium")).stamp;
  const z = METHOD.sizing;
  const s = startInput();

  return (
    <PublicFrame path={PATH} crumb="Renovation estimator" signedIn={signedIn}>
      <JsonLd data={graph([breadcrumbNode([{ name: "Renovation estimator", path: PATH }])])} />

      <section className={`${WRAP} pb-6 pt-10 sm:pt-14`}>
        <div className="max-w-[820px]">
          <p className={EYEBROW}>Free · No account · Nothing you type is saved</p>
          <h1 className="mt-4 text-balance text-[38px] font-medium leading-[1.07] tracking-[-0.05em] text-[#f3f3ed] sm:text-[56px]" data-est-title>
            Renovation cost estimator
          </h1>
          <p className={`mt-5 max-w-[700px] ${BODY}`} data-est-lede>
            Price a flip&apos;s renovation one job at a time. Give the house&apos;s living area and bathrooms, then choose for each part whether to leave it, refresh it or replace it. Every job shows a typical cost, its range, and how far
            the price can be trusted.
          </p>
          <p className="mt-3 max-w-[700px] text-sm text-[#aeb7aa]" data-est-list>
            Prices are {pricesWords(stamp)} at flip-grade finishes, from RenoFlip&apos;s price list as updated {listDay(stamp.updatedAt)}.
          </p>
        </div>
      </section>

      <section className={`${WRAP} pb-4 pt-4`}>
        <RenoEstimator list={forBrowser(list)} reserve={reserve} />
      </section>

      <section className={`${WRAP} pb-4 pt-12 sm:pt-16`} data-est-how>
        <div className="grid grid-cols-1 gap-8 border-t border-[#2c342d] pt-12 lg:grid-cols-[346px_1fr] lg:gap-[45px]">
          <div>
            <p className={EYEBROW}>How a job is sized</p>
            <h2 className={`${H2} mt-3`}>Counted where it can be. Estimated where it cannot.</h2>
            <p className="mt-4 text-[14px] leading-relaxed text-[#aeb7aa]">A line that rests on an estimated quantity says so, in its own words, under the job.</p>
          </div>
          <dl className="grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-2">
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">Floors and interior paint</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">By the living area you enter, at a price for each square foot.</dd>
            </div>
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">Bathrooms</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">By their number, each at one bathroom&apos;s price. (An analysis that cannot tell how many a house has prices {BATHS_WHEN_UNKNOWN}.)</dd>
            </div>
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">Windows</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">
                New windows: one for about every {SQFT_PER_WINDOW} sq ft of living area, never fewer than {z.windowsMin} or more than {z.windowsMax}. A repair of the ones there is a flat price.
              </dd>
            </div>
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">Roof and siding</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">
                A new roof as a one-storey roof over the living area, with {pct(ROOF_FACTOR - 1)} more for pitch and overhangs, and never less than {(z.roofSquaresMin * 100).toLocaleString("en-US")} sq ft of it; a treatment and minor repair
                of the roof that is there is a flat price. New siding as about {SIDING_FACTOR} sq ft for each sq ft of living area, never less than {z.sidingSqftMin} sq ft. A two-storey house has less roof than this, and more wall.
              </dd>
            </div>
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">Kitchen, exterior paint, yard, electrical, plumbing, heating</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">
                Flat typical prices, whatever the size: a repipe is priced for a two-bathroom house however many bathrooms you enter. That is why a small house&apos;s renovation costs more for each square foot than a large one&apos;s.
              </dd>
            </div>
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">Basement</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">Cleaning one up or finishing it is priced as {BASEMENT_SQFT.toLocaleString("en-US")} sq ft, because its real size is not something this page asks for.</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className={`${WRAP} pb-4 pt-12 sm:pt-16`} data-est-trust>
        <div className="border-t border-[#2c342d] pt-12">
          <p className={EYEBROW}>How far to trust it</p>
          <h2 className={`${H2} mt-3 max-w-[720px]`}>An estimate is not a quote.</h2>
          <div className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-3">
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-[#f3f3ed]">Each price is a pick from a range</h3>
              <p className={`mt-2 ${BODY}`}>
                Every job has one price and a typical range around it, for flip-grade finishes. The mark beside a job says what the researched price rests on: <strong className="font-semibold text-[#f3f3ed]">{CONFIDENCE_WORDS.good}</strong>{" "}
                (a published figure for that job), <strong className="font-semibold text-[#f3f3ed]">{CONFIDENCE_WORDS.rough}</strong> (adjusted from a wider source) or <strong className="font-semibold text-[#f3f3ed]">{CONFIDENCE_WORDS.guess}</strong> (no
                priced source found). A price RenoFlip has since set itself carries no such mark: it says &ldquo;RenoFlip&apos;s own figure&rdquo;.
              </p>
            </div>
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-[#f3f3ed]">The prices are for one region</h3>
              <p className={`mt-2 ${BODY}`}>
                They are {pricesWords(stamp)}. The same list is used wherever a house is, so anywhere else treat the total as a starting point and move it by what you know of your own market. They are prices for the job done, installed.
              </p>
            </div>
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-[#f3f3ed]">A bid replaces all of it</h3>
              <p className={`mt-2 ${BODY}`}>
                This is an allowance to work a deal with before anyone has walked the house. A contractor&apos;s written bid for that house is a quote; this is not, and where the two differ the bid is right. Until you have one, the deal math
                adds a reserve of {pct(reserve)} to the renovation.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className={`${WRAP} pb-4 pt-12 sm:pt-16`} data-est-profit>
        <div className="border-t border-[#2c342d] pt-12">
          <p className={EYEBROW}>What the scope does to the deal</p>
          <h2 className={`${H2} mt-3 max-w-[720px]`}>The same house, three sizes of job.</h2>
          <p className={`mt-4 max-w-[760px] ${BODY}`}>
            A {START_HOUSE.sqft.toLocaleString("en-US")} sq ft house with {START_HOUSE.baths} bathrooms, at the three starting points. The profit column puts each total into the flip calculator&apos;s example: bought for {usd(s.price)}, sold for{" "}
            {usd(s.resale)} after {s.months} months. The resale value and the months are held the same in all three rows to show what the cost alone does; on a real house a different job changes both.
          </p>
          <div className="mt-6 overflow-x-auto rounded-[14px] border border-[#2c362d] bg-[#161c17]">
            <table className="w-full min-w-[640px] border-collapse text-sm" data-est-levels>
              <caption className="sr-only">Three levels of renovation on the same house: the cost of each and the profit it leaves in the calculator&apos;s example</caption>
              <thead>
                <tr className="border-b border-[#2c362d]">
                  {["Level", "Typical cost", "Typical range", "Profit in the example"].map((h, i) => (
                    <th key={h} scope="col" className={`px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#aeb7aa] ${i === 0 ? "text-left" : "text-right"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2c362d]">
                {levels.map((l) => (
                  <tr key={l.id} data-est-level={l.id}>
                    <th scope="row" className="px-4 py-3 text-left align-top font-normal">
                      <span className="block font-semibold text-[#f3f3ed]">{l.name}</span>
                      <span className="block max-w-[420px] text-xs leading-snug text-[#8f988f]">{l.words}</span>
                    </th>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right align-top font-semibold text-[#e5e7e0]">{usd(l.cost)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right align-top text-[#c9cec6]">
                      {usd(l.low)} to {usd(l.high)}
                    </td>
                    <td className={`tabular whitespace-nowrap px-4 py-3 text-right align-top font-semibold ${l.profit < 0 ? "text-[#ff9c8a]" : "text-[#8fe0ad]"}`}>
                      {l.profit < 0 ? "−" : ""}
                      {usd(l.profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={`mt-5 max-w-[760px] ${BODY}`}>
            The width of the range matters as much as the middle. The heavy job&apos;s typical range alone spans {usd(levels[2].high - levels[2].low)}. That spread is the reason to get a bid before you lean on any single number, and the
            reason the{" "}
            <Link href="/guides/maximum-allowable-offer" className={LINK}>
              offer limit
            </Link>{" "}
            should leave room.
          </p>
        </div>
      </section>

      <section className={`${WRAP} pb-14 pt-12`}>
        <div className="flex flex-col gap-4 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <div className="min-w-0">
            <h2 className="text-[22px] font-medium tracking-[-0.03em] text-[#f3f3ed] sm:text-[26px]">Not sure which parts need what?</h2>
            <p className={`mt-2 max-w-[640px] ${BODY}`}>
              That is the part a RenoFlip analysis does for you: it reads a listing&apos;s photos room by room, says which parts need a refresh and which a replacement, and prices that plan from this same list. Read{" "}
              <Link href="/methodology" className={LINK}>
                how it works
              </Link>
              .
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
            <Link href={into("/app/analyze")} className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-est-start>
              {startLabel}
            </Link>
            <Link href="/house-flipping-calculator" className="inline-flex min-h-[50px] items-center justify-center rounded-[7px] border border-[#59625a] px-6 text-sm font-medium text-white hover:border-white">
              Flip calculator
            </Link>
          </div>
        </div>
      </section>
    </PublicFrame>
  );
}
