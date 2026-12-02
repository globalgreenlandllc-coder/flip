import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { TYPICAL_FOR_EVERYONE, TYPICAL_INSURANCE, TYPICAL_MONEY, TYPICAL_TAX_SHARE } from "@/lib/engine/money";
import { planSettings } from "@/lib/plans/store";
import { withReturn } from "@/lib/auth/return-to";
import { isPublished, pageMetadata, publicTitle } from "@/lib/seo/site";
import { breadcrumbNode, graph } from "@/lib/seo/json-ld";
import { JsonLd } from "@/components/seo/json-ld";
import { Explorer } from "@/components/landing/explorer";
import { SampleDealProvider } from "@/components/landing/sample-deal";
import { SampleReport } from "@/components/public/sample-report";
import { PublicFrame, WRAP } from "@/components/public/public-frame";

/*
 * /sample-property-analysis: a sample analysis anyone can read without an account (2026-12-02, the owner's SEO
 * brief). It is the home page's sample house, the same made-up one, written out in full: the three levels of work, the
 * chosen one line by line, the most to offer, the cash to bring, the downside, then the home page's explorer on the
 * same figures. Every number is worked out by RenoFlip's own engine from the sample's inputs
 * (components/landing/sample-deal.tsx); the assumptions listed are the engine's typical ones, read from where the
 * engine reads them (lib/engine/money.ts TYPICAL_MONEY), never typed again here.
 *
 * It is a sample and says so at the top and on each part: no real house, address, listing, photo or customer's report
 * is on it. What a real analysis adds that a sample cannot (the photo reading, comparable sales and how solid they
 * are) is said in words that are true of this deployment: sold prices are named only where they are connected.
 *
 * Nothing on it uses an analysis, asks a paid service or needs an account: the figures are arithmetic in the browser.
 */

const PATH = "/sample-property-analysis";
const TITLE = publicTitle("Sample Property Analysis: Renovation Cost, Offer & Profit");
const DESCRIPTION = "A sample RenoFlip analysis of a made-up house: three levels of renovation, the costs line by line, the most to offer, the profit and the downside. No account needed.";

export const metadata: Metadata = pageMetadata(PATH, { title: TITLE, description: DESCRIPTION });

const H2 = "text-balance text-[28px] font-medium leading-[1.1] tracking-[-0.04em] text-[#f3f3ed] sm:text-[36px]";
const BODY = "text-[15px] leading-relaxed text-[#c9cec6] sm:text-[16px]";
const EYEBROW = "text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa] sm:text-[12px]";

const pct = (n: number) => `${+(n * 100).toFixed(1)}%`;
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** The typical numbers the sample is worked with, in words, from the engine's own constants. */
function assumptions(): { name: string; value: string }[] {
  const m = TYPICAL_MONEY;
  return [
    { name: "The loan", value: `${pct(m.lender.purchaseShare)} of the purchase and ${pct(m.lender.rehabShare)} of the renovation, and no more than ${pct(m.lender.resaleCap)} of the resale value` },
    { name: "Interest, points and fees", value: `${pct(m.lender.rate)} a year, ${pct(m.lender.points)} of the loan in points, ${usd(m.lender.flatFees)} in lender fees, and ${m.lender.draws} draws at ${usd(m.lender.drawFee)} each` },
    { name: "Reserve on the renovation", value: `${pct(m.reserve)} added for what photos cannot show` },
    { name: "Holding, each month", value: `Insurance ${usd(m.hold.insurance ?? TYPICAL_INSURANCE)}, utilities ${usd(m.hold.utilities)}, and property tax at ${pct(m.hold.taxShare ?? TYPICAL_TAX_SHARE)} of the price a year` },
    { name: "Selling", value: `Agent commission ${pct(m.sell.commission)}, plus Washington excise tax, title and escrow` },
    { name: "Target profit", value: `${usd(m.target.dollars)}: the profit the offer limit is worked back from` },
  ];
}

export default async function SampleAnalysisPage() {
  if (!isPublished(PATH)) notFound();
  const { userId } = await auth();
  const signedIn = Boolean(userId);
  const plans = await planSettings();
  const realSales = rentcastFromEnv() !== null;
  const into = (path: "/app/analyze" | "/app/studio") => (signedIn ? path : withReturn("/sign-up", path));
  const startLabel = signedIn ? "Analyze a house" : plans.free.first > 0 ? "Analyze one listing free" : "Create an account";

  // What a real analysis adds: each sentence is what RenoFlip does on this deployment (the home page's answers say the same).
  const real: { title: string; text: string }[] = [
    {
      title: "The renovation comes from the photos",
      text: "AI reads the listing's photos, or yours, room by room into a renovation plan priced line by line. In the sample the work is a round figure for each level; on a real house every line is yours to change.",
    },
    realSales
      ? {
          title: "The resale value comes from sold homes",
          text: "Comparable sales come from county public records of sold homes, each shown with its address, date and price. The resale value built on them is an estimate, and each result says how solid its comparable sales are: High, Medium or Low confidence, with a range. Where they are weak, the offer and the profit are worked from no more than the low end of the range, and where the numbers still work the result says CHECK THE COMPS, not GO. Where no sold prices can be found for a house, nothing is made up: when its living area is known, you get the photo reading and the renovation's cost, and enter the resale value you expect.",
        }
      : {
          title: "The resale value is marked for what it is",
          text: "On this site the sales behind a real house's resale value are demo data for now, and every number built on them is marked DEMO.",
        },
    {
      title: "The costs are your own",
      text: "My numbers keeps your lender, closing and holding costs and a contractor's crew discount for every deal. Deal Studio lets you change the price, the renovation, the loan and the timeline on a result, and every number follows without using another analysis.",
    },
    {
      title: "It is an estimate, not an appraisal",
      text: "The resale estimate has not been measured against completed flips yet. RenoFlip does not inspect the house or check its title. Verify the numbers before you offer and before you close.",
    },
  ];

  return (
    <PublicFrame path={PATH} crumb="Sample analysis" signedIn={signedIn}>
      <JsonLd data={graph([breadcrumbNode([{ name: "Sample analysis", path: PATH }])])} />

      <section className={`${WRAP} pb-6 pt-10 sm:pt-14`}>
        <div className="max-w-[820px]">
          <p className="flex flex-wrap items-center gap-3">
            <span className="rounded-[4px] border border-[#46524a] px-2 py-0.5 text-[11px] font-bold tracking-[0.05em] text-[#c9d2c7]" data-sample-page-tag>
              SAMPLE DATA
            </span>
            <span className={EYEBROW}>A made-up house, worked out by RenoFlip&apos;s engine</span>
          </p>
          <h1 className="mt-5 text-balance text-[38px] font-medium leading-[1.07] tracking-[-0.05em] text-[#f3f3ed] sm:text-[56px]" data-sample-title>
            Sample property analysis
          </h1>
          <p className={`mt-5 max-w-[680px] ${BODY}`} data-sample-lede>
            This is what a RenoFlip analysis tells you about a house before you make an offer: what the renovation costs, where every dollar of the sale price goes, the most you can offer for the profit you want, and what is left if the sale
            comes in lower and the work runs over. The house on this page is not real. No address, listing, photo or customer&apos;s report is used.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href={into("/app/analyze")} className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-sample-start>
              {startLabel}
            </Link>
            <Link href="/pricing" className="inline-flex min-h-11 items-center border-b border-[#6b766b] text-sm font-medium text-[#f3f3ed] hover:border-white">
              See pricing
            </Link>
          </div>
        </div>
      </section>

      {TYPICAL_FOR_EVERYONE && (
        <section className={`${WRAP} pb-4 pt-8`} data-sample-assumptions>
          <div className="grid grid-cols-1 gap-8 border-t border-[#2c342d] pt-10 lg:grid-cols-[346px_1fr] lg:gap-[45px]">
            <div>
              <p className={EYEBROW}>Before the numbers</p>
              <h2 className={`${H2} mt-3`}>The assumptions.</h2>
              <p className="mt-4 text-[14px] leading-relaxed text-[#aeb7aa]">
                The sample is a house in Washington worked with the typical numbers RenoFlip starts everyone from. On your own deals each one is yours to change, once, in My numbers.
              </p>
            </div>
            <dl className="grid grid-cols-1 gap-x-10 gap-y-5 sm:grid-cols-2">
              {assumptions().map((a) => (
                <div key={a.name} className="min-w-0 border-b border-[#2c342d] pb-4">
                  <dt className="text-[13px] font-semibold text-[#f3f3ed]">{a.name}</dt>
                  <dd className="mt-1 text-[14px] leading-relaxed text-[#c9cec6]">{a.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}

      <SampleDealProvider>
        <section className={`${WRAP} pb-4 pt-12 sm:pt-16`}>
          <p className={EYEBROW}>The analysis</p>
          <h2 className={`${H2} mt-3 max-w-[720px]`}>More renovation is not always more profit.</h2>
          <p className={`mt-4 max-w-[680px] ${BODY}`}>
            The same house at three levels of work. Each costs more, takes longer and sells for more. What matters is what is left after every cost, and whether it is still there on a bad day.
          </p>
          <div className="mt-8">
            <SampleReport realSales={realSales} />
          </div>
        </section>

        <section className={`${WRAP} pb-4 pt-14 sm:pt-20`}>
          <div className="border-t border-[#2c342d] pt-12">
            <p className={EYEBROW}>Test it</p>
            <h2 className={`${H2} mt-3 max-w-[720px]`}>See the upside. Make room for the downside.</h2>
            <p className={`mt-4 max-w-[680px] ${BODY}`}>The level chosen above in three cases: as planned, with the resale 10% lower and the work 20% higher, and that downside held one more month.</p>
            <div className="mt-10">
              <Explorer studioHref={into("/app/studio")} />
            </div>
          </div>
        </section>
      </SampleDealProvider>

      <section className={`${WRAP} pb-6 pt-14 sm:pt-20`} data-sample-real>
        <div className="border-t border-[#2c342d] pt-12">
          <p className={EYEBROW}>On a real house</p>
          <h2 className={`${H2} mt-3 max-w-[720px]`}>What a real analysis adds.</h2>
          <ul className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-2">
            {real.map((x) => (
              <li key={x.title} className="min-w-0">
                <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-[#f3f3ed]">{x.title}</h3>
                <p className={`mt-2 ${BODY}`}>{x.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${WRAP} pb-14 pt-10`}>
        <div className="flex flex-col gap-4 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <div className="min-w-0">
            <h2 className="text-[22px] font-medium tracking-[-0.03em] text-[#f3f3ed] sm:text-[26px]">Now try it on a house you are looking at.</h2>
            <p className={`mt-2 ${BODY}`}>
              {plans.free.first > 0 ? `Paste a listing's link or drop in its photos. Your first ${plans.free.first === 1 ? "listing analysis is" : `${plans.free.first} listing analyses are`} free, with no credit card.` : "Paste a listing's link or drop in its photos."}
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
            <Link href={into("/app/analyze")} className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-sample-start-2>
              {startLabel}
            </Link>
            <Link href="/pricing" className="inline-flex min-h-[50px] items-center justify-center rounded-[7px] border border-[#59625a] px-6 text-sm font-medium text-white hover:border-white">
              Pricing
            </Link>
          </div>
        </div>
      </section>
    </PublicFrame>
  );
}
