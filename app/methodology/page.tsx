import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { REAL_SALES_CONFIG, REAL_SALES_TIERS } from "@/lib/engine/defaults";
import { TYPICAL_INSURANCE, TYPICAL_MONEY, TYPICAL_TAX_SHARE } from "@/lib/engine/money";
import { STATE_TABLES } from "@/lib/engine/states";
import { BASEMENT_SQFT, BATHS_WHEN_UNKNOWN, PRICE_REGION, RESEARCHED_ON, ROOF_FACTOR, SIDING_FACTOR, SQFT_PER_WINDOW } from "@/lib/engine/prices";
import { planSettings } from "@/lib/plans/store";
import { withReturn } from "@/lib/auth/return-to";
import { METHOD } from "@/lib/public/method";
import { isPublished, pageMetadata, publicPage, publicTitle } from "@/lib/seo/site";
import { articleNode, breadcrumbNode, graph } from "@/lib/seo/json-ld";
import { JsonLd } from "@/components/seo/json-ld";
import { PublicFrame, WRAP } from "@/components/public/public-frame";

/*
 * /methodology: how RenoFlip gets its numbers, and what they cannot tell you (2026-12-02, the owner's SEO brief).
 * Each sentence says what the code does, and each number in a sentence is read from where the code keeps it: the
 * search steps and the comparable-sales rules from lib/engine/defaults.ts, the sizing rules and the price list's
 * region and day from lib/engine/prices.ts, the typical money from lib/engine/money.ts, and the few figures the engine
 * keeps as plain numbers inside a function (the confidence rule, how long an answer is kept, when a sale is called
 * old, the least and most a job is sized at) from lib/public/method.ts, which a test holds against those functions'
 * own text.
 *
 * What is true only where real sold prices are connected (`realSales`: lib/data/house-data.ts rentcastFromEnv) is said
 * only there; a deployment without them says its house records and sales are demo data. Nothing here claims an
 * accuracy: none has been measured, and the page says so in a section of its own. No data agreement, coverage or feed
 * is claimed beyond what the code asks for. The deal math is described as the itemised numbers work it
 * (TYPICAL_FOR_EVERYONE: a test fails if that switch goes off, since the description would then be of something a
 * result does not do).
 *
 * To keep true: a change to how a result is worked (lib/engine, lib/data, lib/vision) is a change to this page; change
 * the words and the page's `changed` day (lib/seo/site.ts PUBLIC_PAGES). "Where it works" states today's coverage.
 */

const PATH = "/methodology";
const PUBLISHED = "2026-12-02";
const HEADLINE = "How RenoFlip gets its numbers";
const TITLE = publicTitle("Methodology: How RenoFlip Works Out Renovation Cost, Resale Value & Profit");
const DESCRIPTION = "How RenoFlip gets its numbers: what it reads from a listing, how the photos are read, where renovation prices and resale values come from, how the offer limit and the verdict are worked out, and what has not been measured.";

export const metadata: Metadata = pageMetadata(PATH, { title: TITLE, description: DESCRIPTION });

const H2 = "mt-14 scroll-mt-6 text-balance text-[26px] font-medium leading-[1.14] tracking-[-0.04em] text-[#f3f3ed] sm:text-[32px]";
const P = "mt-4 text-[16px] leading-[1.7] text-[#c9cec6]";
const UL = "mt-4 list-disc space-y-2.5 pl-5 text-[16px] leading-[1.7] text-[#c9cec6] marker:text-[#6b766b]";
const LINK = "font-medium text-[#ffbe95] underline underline-offset-2 hover:text-white";
const STRONG = "font-semibold text-[#f3f3ed]";

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number, digits = 1) => `${+(n * 100).toFixed(digits)}%`;
const miles = (n: number) => (n === 0.5 ? "half a mile" : `${n} mile${n === 1 ? "" : "s"}`);
const nth = (share: number) => `${Math.round(share * 100)}th`;
const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

export default async function MethodologyPage() {
  if (!isPublished(PATH)) notFound();
  const [{ userId }, plans] = await Promise.all([auth(), planSettings()]);
  const signedIn = Boolean(userId);
  const realSales = rentcastFromEnv() !== null;
  const changed = publicPage(PATH)?.changed ?? PUBLISHED;
  const into = (path: "/app/analyze") => (signedIn ? path : withReturn("/sign-up", path));
  const startLabel = signedIn ? "Analyze a house" : plans.free.first > 0 ? "Analyze one listing free" : "Create an account";

  const m = TYPICAL_MONEY;
  const cfg = REAL_SALES_CONFIG;
  const z = METHOD.sizing;
  // RenoFlip has cost factors for areas outside the price list's own (lib/engine/states.ts): none yet as this is written.
  const areaFactors = Boolean(STATE_TABLES.area.seattle) && (Object.keys(STATE_TABLES.area.states).length > 0 || STATE_TABLES.area.places.length > 0);
  // The engine's five cuts of sold homes, nearest and newest first (lib/engine/defaults.ts REAL_SALES_TIERS). The first
  // three lie inside the first request for data (1 mile, 12 months); the fourth and fifth are the two wider requests
  // (lib/data/house-data.ts STEPS).
  const [near, mid, first, wider, widest] = REAL_SALES_TIERS;
  const contents: [string, string][] = [
    ["reads", "What an analysis reads"],
    ["photos", "How the photos are read"],
    ["renovation", "What the renovation costs"],
    ["resale", "What the house will sell for"],
    ["deal", "The deal math"],
    ["verdict", "The verdict"],
    ["fresh", "How fresh the numbers are"],
    ["unmeasured", "What has not been measured"],
    ["change", "What you can change"],
    ["where", "Where it works"],
  ];

  return (
    <PublicFrame path={PATH} crumb="Methodology" signedIn={signedIn}>
      <JsonLd data={graph([articleNode({ path: PATH, headline: HEADLINE, description: DESCRIPTION, published: PUBLISHED, modified: changed }), breadcrumbNode([{ name: "Methodology", path: PATH }])])} />

      <article className={`${WRAP} pb-10 pt-10 sm:pt-14`} data-method>
        <div className="mx-auto max-w-[780px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa] sm:text-[12px]">Methodology</p>
          <h1 className="mt-4 text-balance text-[36px] font-medium leading-[1.08] tracking-[-0.05em] text-[#f3f3ed] sm:text-[52px]" data-method-title>
            {HEADLINE}
          </h1>
          <p className="mt-4 text-sm text-[#8f988f]" data-method-date>
            By RenoFlip · Updated {longDate(changed)}
          </p>
          <p className={`${P} mt-8 text-[18px] text-[#e5e7e0]`} data-method-lede>
            A RenoFlip analysis is three things put together: a reading of the house&apos;s photos, a renovation priced from a list of job prices, and deal arithmetic on costs you can change. This page says where each number comes from,
            how it is worked out, and what it cannot tell you. It is an estimate throughout, not an appraisal.
          </p>

          <nav aria-label="On this page" className="mt-8 rounded-[14px] border border-[#2c362d] bg-[#161c17] px-5 py-4" data-method-contents>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#aeb7aa]">On this page</p>
            <ol className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1.5 text-sm text-[#c9cec6] sm:grid-cols-2">
              {contents.map(([id, name], i) => (
                <li key={id}>
                  <a href={`#${id}`} className="underline-offset-2 hover:text-white hover:underline">
                    {i + 1}. {name}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <h2 id="reads" className={H2}>
            1. What an analysis reads
          </h2>
          <p className={P}>An analysis starts from a listing&apos;s link, the browser button on a listing&apos;s page, or photos you upload with the asking price. From there it takes:</p>
          <ul className={UL}>
            <li>
              <span className={STRONG}>The photos.</span> Up to {METHOD.photos} of them: yours first, then the listing&apos;s.
            </li>
            <li>
              <span className={STRONG}>The asking price.</span> The one you type, or else the listing&apos;s.
            </li>
            <li>
              <span className={STRONG}>What the listing says about the house.</span> Its living area, bedrooms, bathrooms and year built, each kept with where it was read. A fact is taken from a line that states it, never from a sentence that only
              mentions it.
            </li>
          </ul>
          <p className={P} data-method-ways>
            With RenoFlip&apos;s browser button installed, a listing is read in your own browser, on Zillow, Redfin, Realtor.com and Trulia pages, whether you press the button on the listing or paste its link. Without it, a pasted link is read
            by RenoFlip&apos;s server, and listing sites often refuse a server. When a page cannot be read, RenoFlip finds the home by its address in for-sale records and looks for the same listing on Estately; it takes only the listing the home is for sale under now, never an earlier, sold one, and says on the result where the listing was read. Where no photos can be found, it asks how much work the house needs, and the result says no photos were read. Your own photos always work.
          </p>
          {realSales && (
            <p className={P} data-method-finder>
              A home found in Find deals that has no photos can be worked from a level of repair you pick. Then no photo is read, and its result is never a GO: where the numbers work, it says CHECK FIRST.
            </p>
          )}

          <h2 id="photos" className={H2}>
            2. How the photos are read
          </h2>
          <p className={P}>
            The photos are read once, by an AI model from Anthropic. It is sent the photos and one line of the house&apos;s facts (address, ZIP code, size, rooms, year built). It is not sent the price or anything about the deal. It answers in a
            fixed form:
          </p>
          <ul className={UL}>
            <li>the house&apos;s overall condition, on {METHOD.conditions} levels from distressed to renovated;</li>
            <li>each room or area it can see: its condition, its level of finish, what is wrong, and what is good enough to keep;</li>
            <li>for each of {METHOD.categories} parts of a house (kitchen, bathrooms, floors, paint, exterior, yard, windows, roof, electrical, plumbing, heating, basement): whether it needs nothing, a refresh, a replacement, or cannot be seen;</li>
            <li>red flags that change a budget, and what the photos cannot show.</li>
          </ul>
          <p className={P}>
            That reading decides which jobs go into the renovation plan, and the overall condition sets how far the house is taken to stand from a renovated one. It sets no price, no offer and no profit: those are arithmetic. A photo can be
            misread, and a photo cannot show what is behind a wall, so the plan is a starting point to walk through, not a finding.
          </p>
          <p className={P}>
            A kitchen, a bathroom, a roof, the electrical, the plumbing or the heating that the photos do not show is budgeted as a refresh until you have seen it, because a $0 line there would flatter the deal. Other parts that cannot be seen
            are left at $0 and marked to verify.
          </p>

          <h2 id="renovation" className={H2}>
            3. What the renovation costs
          </h2>
          <p className={P}>
            Each job is priced from RenoFlip&apos;s price list: typical {PRICE_REGION} prices at flip-grade finishes, researched on {longDate(RESEARCHED_ON)}, with RenoFlip&apos;s own corrections on top where it has made any. Every job has a
            price for a cosmetic refresh and one for a full replacement, a typical range, and the share of the price that is labor. Not every researched price rests on the same ground: some are published figures for that job, some are adjusted
            from a wider source, and some are guesses where no priced source was found. The list keeps which is which.
          </p>
          <p className={P}>A job is sized from what is known about the house, and estimated from its living area where nothing says:</p>
          <ul className={UL} data-method-sizing>
            <li>floors and interior paint by the living area; bathrooms by their number ({BATHS_WHEN_UNKNOWN} when it is not known, said on the line);</li>
            <li>
              new windows, one for about every {SQFT_PER_WINDOW} sq ft of living area, never fewer than {z.windowsMin} or more than {z.windowsMax};
            </li>
            <li>
              a new roof, as a one-storey roof over the living area with {pct(ROOF_FACTOR - 1, 0)} more for pitch and overhangs, never less than {(z.roofSquaresMin * 100).toLocaleString("en-US")} sq ft of it;
            </li>
            <li>
              new siding, about {SIDING_FACTOR} sq ft for each sq ft of living area, never less than {z.sidingSqftMin} sq ft; a basement, as {BASEMENT_SQFT.toLocaleString("en-US")} sq ft;
            </li>
            <li>a kitchen, exterior paint, the yard, a repair of the windows or the roof that are there, and the electrical, plumbing and heating jobs, at flat typical prices.</li>
          </ul>
          <p className={P}>
            A reserve is added to the plan for what photos cannot show: {pct(m.reserve)} unless you set your own. Jobs that no photo shows (a sewer line, an oil tank, a foundation) are listed as options with their prices and are not counted
            unless you add them. A condo&apos;s exterior, roof, windows and yard are left out as the association&apos;s, and can be put back.
          </p>
          <p className={P}>
            These are typical prices for the job done, installed. None is a quote.{" "}
            {areaFactors
              ? `For a house outside ${PRICE_REGION} the list's prices are multiplied by an area cost factor for its state or place where RenoFlip has one, and the result says which; elsewhere the list's own prices stand.`
              : "The same list prices a house wherever it is: RenoFlip has no cost factors for other areas yet."}{" "}
            You can try the list yourself in the{" "}
            <Link href="/renovation-cost-estimator" className={LINK}>
              renovation cost estimator
            </Link>
            .
          </p>

          <h2 id="resale" className={H2}>
            4. What the house will sell for
          </h2>
          {realSales ? (
            <>
              <p className={P} data-method-real>
                The resale value is estimated from homes that have sold nearby, taken from county public records supplied by RentCast. RenoFlip looks the house up by its address; if the record it gets back is not that address, it uses no sold
                prices rather than a neighbor&apos;s.
              </p>
              <ul className={UL} data-method-steps>
                <li>
                  <span className={STRONG}>The search.</span> It asks for homes sold within {miles(first.radiusMiles)} and {first.months} months, and uses the nearest and newest first: those within {miles(near.radiusMiles)} and {near.months}{" "}
                  months and within {pct(near.sqftTolerance, 0)} of the house&apos;s living area if there are at least {cfg.minComps} comparable ones, else within {miles(mid.radiusMiles)} and {mid.months} months, else the whole{" "}
                  {miles(first.radiusMiles)} and {first.months} months. Only if that is still fewer than {cfg.minComps} does it widen: to {miles(wider.radiusMiles)} and {wider.months} months, then to {miles(widest.radiusMiles)} and{" "}
                  {widest.months} months.
                </li>
                <li>
                  <span className={STRONG}>The adjustments.</span> Each sold home&apos;s price is adjusted for how it differs from the house: living area, lot, bedrooms, bathrooms, garage and age. A fact missing on either side makes no
                  adjustment. A sale that would need more than {pct(cfg.grossAdjustmentCap, 0)} of adjustment in all is dropped as not comparable.
                </li>
                <li>
                  <span className={STRONG}>The value.</span> The weighted middle of up to {cfg.maxComps} comparable sales; nearer, newer and more alike count for more. The range beside it runs from the {nth(METHOD.range.low)} to the{" "}
                  {nth(METHOD.range.high)} weighted percentile of their adjusted prices.
                </li>
              </ul>
              <p className={P}>
                Two things public records do not say, and RenoFlip does not pretend to know. They do not say what condition a home sold in, so there is no adjustment for condition. And sold prices are used as they were on the day of sale,
                with no adjustment for how the market has moved since.
              </p>
              <p className={P} data-method-confidence>
                Every estimate says how solid its own comparable sales are. <span className={STRONG}>Medium</span> means at least {METHOD.medium.comps} comparable sales, with that range narrower than {pct(METHOD.medium.spread, 0)} of the value,
                found within {miles(first.radiusMiles)} and {first.months} months. <span className={STRONG}>Low</span> means fewer, a wider range, or sales found only by widening the search. Because records do not say condition, no estimate on
                public records is marked High today.
              </p>
              <p className={P}>
                Where the confidence is Low, the offer and the profit are worked from no more than the low end of the range, and a deal whose numbers work says CHECK THE COMPS, not GO. Where no sold prices can be found at all, none is made
                up: when the living area is known you get the photo reading and the renovation&apos;s cost, and enter the resale value you expect.
              </p>
              <p className={P}>The rates behind the adjustments are starting values. They have not been fitted to local sales yet.</p>
            </>
          ) : (
            <p className={P} data-method-demo>
              On this site, real sold prices are not connected. A real house&apos;s record and the sales behind its resale value are demo data, and every number built on them is marked DEMO. Only the photo reading is real. Nothing on a result
              here should be read as what a real house would sell for.
            </p>
          )}

          <h2 id="deal" className={H2}>
            5. The deal math
          </h2>
          <p className={P}>With a renovation cost and a resale value in hand, the rest is arithmetic on costs, each on a line of its own:</p>
          <ul className={UL}>
            <li>
              <span className={STRONG}>Buying:</span> your half of the escrow fee, title and recording, inspection and the like; and, in a state where the buyer customarily pays them, the owner&apos;s title policy and a transfer tax.
            </li>
            <li>
              <span className={STRONG}>The loan:</span> the lower of a share of the price plus the work and a cap against the resale value; its interest, points, fees and draw fees.
            </li>
            <li>
              <span className={STRONG}>Holding, each month:</span> property tax (your own figure, else the county record&apos;s, else the listing&apos;s, else the state&apos;s typical rate), insurance (your own, else a typical figure for the
              state), utilities and association dues.
            </li>
            <li>
              <span className={STRONG}>Selling:</span> the agents&apos; commission, the house&apos;s state&apos;s tax on the sale, your half of the escrow fee, the owner&apos;s title policy where the seller customarily pays it, staging and credits to
              the buyer.
            </li>
          </ul>
          <p className={P}>
            Until you save your own, the costs are typical ones: a loan at {pct(m.lender.rate, 2)} with {pct(m.lender.points, 2)} in points, funding {pct(m.lender.purchaseShare)} of the price and {pct(m.lender.rehabShare)} of the work; a{" "}
            {pct(m.sell.commission, 2)} commission; a target profit of {usd(m.target.dollars)}. They were gathered from public pages. None is a quote, and a lender&apos;s term sheet always wins.
          </p>
          <p className={P}>
            Profit is the resale value less every cost. The most you can offer is the price at which that profit is exactly your target. It is searched for, not read off a formula, because the loan has a cap and the taxes and fees come in
            steps. The{" "}
            <Link href="/guides/maximum-allowable-offer" className={LINK}>
              guide to the maximum allowable offer
            </Link>{" "}
            walks through it, and the{" "}
            <Link href="/house-flipping-calculator" className={LINK}>
              flip calculator
            </Link>{" "}
            runs the same arithmetic on numbers you type.
          </p>
          <p className={P}>Among the things not counted: income tax on the profit, a city&apos;s or a county&apos;s own transfer tax on top of the state&apos;s, and a fee for extending a loan past its term.</p>

          <h2 id="verdict" className={H2}>
            6. The verdict
          </h2>
          <p className={P}>A result&apos;s verdict is a rule, applied the same way every time:</p>
          <ul className={UL} data-method-verdicts>
            <li>
              <span className={STRONG}>GO:</span> the profit makes your target, and it is still above $0 in every one of {METHOD.stress.cases} cases that run to a resale value {pct(METHOD.stress.resale, 0)} lower with the work{" "}
              {pct(METHOD.stress.work, 0)} higher.
            </li>
            <li>
              <span className={STRONG}>TIGHT:</span> there is a profit, but it is short of the target or does not hold in every one of those cases.
            </li>
            <li>
              <span className={STRONG}>NO GO:</span> no profit at the price worked.
            </li>
            {realSales && (
              <>
                <li>
                  <span className={STRONG}>CHECK THE COMPS:</span> the numbers say GO, but the comparable sales behind the resale value are weak.
                </li>
                <li>
                  <span className={STRONG}>WORKS BY YOUR RESALE VALUE:</span> the numbers say GO on a resale value you entered yourself, not one estimated from sold homes.
                </li>
              </>
            )}
            <li>
              <span className={STRONG}>CHECK FIRST:</span> the numbers say GO, but something has to be checked before they can be relied on, such as a resale value typed above what the house is estimated to reach fully renovated.
            </li>
          </ul>
          <p className={P}>A verdict is arithmetic on assumptions. It is never a promise that a deal will make money.</p>

          <h2 id="fresh" className={H2}>
            7. How fresh the numbers are
          </h2>
          <ul className={UL}>
            <li>
              <span className={STRONG}>The listing</span> is read at the moment of the analysis.
            </li>
            {realSales && (
              <>
                <li>
                  <span className={STRONG}>Sold homes</span> can be up to {first.months}, {wider.months} or {widest.months} months old, depending on how far the search had to widen. A sale reaches public records weeks to months after it closes.
                  When the newest comparable sale is more than {METHOD.staleMonths} months old, the result says so.
                </li>
                <li>
                  <span className={STRONG}>Answers are kept</span> so the same house is not looked up twice: a house&apos;s record for {METHOD.kept.record} days, a search for sold homes for {METHOD.kept.sales} days. A result shows the day its
                  sold prices were read.
                </li>
              </>
            )}
            <li>
              <span className={STRONG}>Renovation prices</span> are the list as it stands when the analysis runs.
            </li>
            <li>
              <span className={STRONG}>A saved deal</span> keeps the prices and the terms it was worked with. A later change to the price list reaches new analyses only.
            </li>
          </ul>

          <h2 id="unmeasured" className={H2}>
            8. What has not been measured
          </h2>
          <p className={P} data-method-unmeasured>
            RenoFlip&apos;s resale estimate has not been measured against completed flips yet, so there is no accuracy figure to give you, and none is claimed. The rates used to adjust comparable sales, and the share of the uplift each kind
            of work is taken to add, are starting values. The renovation prices are typical figures, some of them guesses.
          </p>
          <p className={P}>
            RenoFlip does not inspect a house, check its title or its permits, or know what a contractor will bid. It is not an appraisal. Before you offer, {realSales ? "check the comparable sales it shows you, " : ""}walk the house, and get
            a bid for the work.
          </p>

          <h2 id="change" className={H2}>
            9. What you can change
          </h2>
          <p className={P}>
            On a result, Deal Studio lets you change the price, the months, the target, the reserve, each cost line, and each line of the renovation: its level of work, its cost, a count, your crew&apos;s labor prices, and jobs to add. Every
            number follows, and none of it uses another analysis. (A deal saved before its terms were kept opens as it was analysed and cannot be changed.) My numbers keeps your own lender, closing and holding costs for every deal. Where you
            know the resale value better than the estimate, you can enter your own.
          </p>

          <h2 id="where" className={H2}>
            10. Where it works
          </h2>
          <ul className={UL} data-method-where>
            <li>
              <span className={STRONG}>Renovation prices are {PRICE_REGION} prices.</span>{" "}
              {areaFactors
                ? "For a house in another area they are scaled by that area's cost factor where RenoFlip has one; where it has none, the result says the house is outside the list's area and asks you to adjust the costs in the plan."
                : "For a house whose ZIP code is outside that area the result says so and asks you to adjust the costs in the plan."}
            </li>
            <li>
              <span className={STRONG}>The tax on a sale follows the house&apos;s state.</span> In Washington it is the state&apos;s excise tax by its own dated table, plus a local rate. For every other state RenoFlip keeps a table of the
              state&apos;s transfer tax and who customarily pays it, and counts the seller&apos;s part on the sale and the buyer&apos;s part on the purchase. A few of those rates were read on the state&apos;s own pages; most come from a published
              summary and are marked est. on the result. A city&apos;s or a county&apos;s own tax on top is not counted, and the line says so. Your own rate, once set, takes the table&apos;s place.
            </li>
            <li>
              <span className={STRONG}>Typical insurance and property tax follow the state too.</span> Insurance is RenoFlip&apos;s typical {usd(TYPICAL_INSURANCE)} a month, scaled by how the state&apos;s average homeowners premium compares with
              Washington&apos;s. Where the county record and the listing give no property tax, the state&apos;s typical rate is used ({pct(TYPICAL_TAX_SHARE, 2)} of the price a year in Washington). Both are averages for a state, not a figure
              for a house.
            </li>
            <li>
              <span className={STRONG}>Who pays the owner&apos;s title policy</span> follows the state&apos;s custom: the seller, the buyer, or half each. Where sources disagree it is counted as the seller&apos;s, and the line says the custom
              varies.
            </li>
            <li>
              <span className={STRONG}>The typical escrow fee</span> comes from a Washington fee schedule and is used everywhere as a ballpark.
            </li>
            {realSales && (
              <li>
                <span className={STRONG}>Sold prices</span> depend on what a county publishes. Where records carry sale dates but no prices, there are no sold prices to use. Land, apartment buildings and multi-family homes are not valued.
              </li>
            )}
          </ul>

          <div className="mt-12 flex flex-col gap-4 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] px-6 py-7 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <p className="min-w-0 text-[18px] font-medium tracking-[-0.02em] text-[#f3f3ed]">See it worked on a made-up house.</p>
            <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
              <Link href="/sample-property-analysis" className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-method-sample>
                Sample analysis
              </Link>
              <Link href={into("/app/analyze")} className="inline-flex min-h-[50px] items-center justify-center rounded-[7px] border border-[#59625a] px-6 text-sm font-medium text-white hover:border-white" data-method-start>
                {startLabel}
              </Link>
            </div>
          </div>
        </div>
      </article>
    </PublicFrame>
  );
}
