import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { TYPICAL_INSURANCE, TYPICAL_MONEY, TYPICAL_TAX_SHARE, typicalEscrowHalf } from "@/lib/engine/money";
import { planSettings } from "@/lib/plans/store";
import { withReturn } from "@/lib/auth/return-to";
import { flipCalc, inputFromQuery, seventyRuleOffer, startInput } from "@/lib/public/flip-calc";
import { isPublished, pageMetadata, publicTitle } from "@/lib/seo/site";
import { breadcrumbNode, graph } from "@/lib/seo/json-ld";
import { JsonLd } from "@/components/seo/json-ld";
import { FlipCalculator } from "@/components/public/flip-calculator";
import { PublicFrame, WRAP } from "@/components/public/public-frame";

/*
 * /house-flipping-calculator: a working flip calculator anyone can use without an account (2026-12-02, the owner's SEO
 * brief). A visitor types the price, the renovation, the resale value and the months and picks the state; the page
 * works the deal with the engine a result uses, on the typical lender, closing and holding numbers and what the state
 * changes in them (lib/public/flip-calc.ts on lib/engine/states.ts), in the browser.
 *
 * It is the deal math only. It reads no photo, looks up no sold price, asks nothing of a paid service and uses no
 * analysis: what a full analysis adds (the renovation from the photos, the resale value from sold homes) is exactly
 * what the visitor has to bring here themselves, and the page says so.
 *
 * Everything under the calculator (what is counted, with which typical numbers; what is left out; how the offer limit
 * is found; the example) is written from the engine's own constants and worked by the same function as the
 * calculator, so the words and the tool cannot disagree. The typical numbers are called typical, never a quote.
 *
 * A link may hand it whole dollars and months ("?renovation=58000", from the renovation estimator); the canonical
 * address has no query.
 */

const PATH = "/house-flipping-calculator";
const TITLE = publicTitle("House Flipping Calculator: Profit, Offer Limit & Every Cost");
const DESCRIPTION = "A free house flipping calculator. Enter the price, the renovation, the resale value and the months: see the profit, the most you can offer, the cash you need and the downside, with every cost on its own line. No account needed.";

export const metadata: Metadata = pageMetadata(PATH, { title: TITLE, description: DESCRIPTION });

const H2 = "text-balance text-[26px] font-medium leading-[1.12] tracking-[-0.04em] text-[#f3f3ed] sm:text-[32px]";
const BODY = "text-[15px] leading-relaxed text-[#c9cec6] sm:text-[16px]";
const EYEBROW = "text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa] sm:text-[12px]";
const LINK = "font-medium text-[#ffbe95] underline underline-offset-2 hover:text-white";

const usd = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const pct = (n: number, digits = 1) => `${+(n * 100).toFixed(digits)}%`;

export default async function FlipCalculatorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isPublished(PATH)) notFound();
  const [{ userId }, query, plans] = await Promise.all([auth(), searchParams, planSettings()]);
  const signedIn = Boolean(userId);
  // Today, read once on the server: the page and the browser then work the same closing day.
  const asOf = new Date().toISOString().slice(0, 10);
  const initial = inputFromQuery(query);
  const into = (path: "/app/analyze" | "/app/numbers") => (signedIn ? path : withReturn("/sign-up", path));
  const startLabel = signedIn ? "Analyze a house" : plans.free.first > 0 ? "Analyze one listing free" : "Create an account";
  // Real sold prices are connected here: only then does an analysis estimate a resale value from sold homes.
  const realSales = rentcastFromEnv() !== null;

  // The example, worked by the calculator's own function.
  const m = TYPICAL_MONEY;
  const s = startInput();
  const ex = flipCalc(s, asOf);
  const atLimit = flipCalc({ ...s, price: ex.offer }, asOf);
  const rule = seventyRuleOffer(s.resale, s.rehab);
  // The example's costs as the calculator's own table shows them (lib/engine/shown.ts: whole dollars that add up), so
  // the sentences under the calculator add up to the figures above them.
  const shown = ex.shown;
  const exCosts = {
    reserve: shown.rehab - s.rehab,
    buying: shown.money?.buy.total ?? 0,
    loan: shown.money?.lender.total ?? 0,
    holding: shown.money?.hold.total ?? 0,
    selling: shown.money?.sell.total ?? 0,
    total: shown.total,
    profit: shown.profit,
  };

  // What is counted, with the typical number it starts from: each from the engine's own constants. What a house's
  // state changes (lib/engine/states.ts) is said as the engine applies it.
  const counted: { name: string; text: string }[] = [
    { name: "The reserve", text: `${pct(m.reserve)} is added to your renovation figure for what turns up once the work starts. Change it under the calculator.` },
    {
      name: "Buying",
      text: `Your half of the escrow fee (a typical fee for the price: ${usd(typicalEscrowHalf(s.price))} on the example), title and recording (${usd(m.buy.title)}), and inspection, survey and the like (${usd(m.buy.other)}), with or without a loan. In a state where the buyer customarily pays the owner's title policy or a transfer tax, that is counted here too.`,
    },
    {
      name: "The loan",
      text: `A loan of ${pct(m.lender.purchaseShare)} of the price and ${pct(m.lender.rehabShare)} of the renovation, never more than ${pct(m.lender.resaleCap)} of the resale value. Interest at ${pct(m.lender.rate, 2)} a year on the whole loan from the first day, ${pct(m.lender.points, 2)} in points, ${usd(m.lender.flatFees)} in lender's fees and ${m.lender.draws} draws at ${usd(m.lender.drawFee)} each. Choose "All cash" and there is no loan: none of these is counted.`,
    },
    {
      name: "Holding, each month",
      text: `Property tax, insurance and utilities (${usd(m.hold.utilities)}) for every month from purchase to sale. In Washington the property tax is ${pct(TYPICAL_TAX_SHARE, 2)} of the price a year and insurance ${usd(TYPICAL_INSURANCE)} a month. In another state the property tax is that state's typical rate, and the ${usd(TYPICAL_INSURANCE)} is scaled by how the state's homeowners premiums compare with Washington's.`,
    },
    {
      name: "Selling",
      text: `The agents' commission (${pct(m.sell.commission, 2)}), your half of the escrow fee, and the owner's title policy (${pct(m.sell.titlePct, 2)} of the resale value) where the seller customarily pays it. The tax on the sale follows the state: in Washington, the state's excise tax by its own table for the day the sale would close, plus a local rate of ${pct(m.sell.localExcise, 2)}; in another state, that state's transfer tax as RenoFlip's table has it, counting the part the seller customarily pays, and nothing where the state has none. You can put your own rates in their place.`,
    },
  ];
  const leftOut: string[] = [
    "Income tax on the profit.",
    "Your own time, and anything that is not in your renovation figure: permits, a dumpster, a surprise behind a wall beyond the reserve.",
    "Homeowners' association dues, staging and cleaning, and credits to the buyer. They are counted at nothing here.",
    "A city's or a county's own transfer tax on top of the state's, where the table's line says it is not counted.",
    "A partner's share of the profit, and a fee for extending a loan past its term.",
    "Whether the house is worth what you typed. The calculator checks neither your resale value nor your renovation cost.",
  ];

  return (
    <PublicFrame path={PATH} crumb="Flip calculator" signedIn={signedIn}>
      <JsonLd data={graph([breadcrumbNode([{ name: "Flip calculator", path: PATH }])])} />

      <section className={`${WRAP} pb-6 pt-10 sm:pt-14`}>
        <div className="max-w-[820px]">
          <p className={EYEBROW}>Free · No account · Nothing you type is saved</p>
          <h1 className="mt-4 text-balance text-[38px] font-medium leading-[1.07] tracking-[-0.05em] text-[#f3f3ed] sm:text-[56px]" data-calc-title>
            House flipping calculator
          </h1>
          <p className={`mt-5 max-w-[700px] ${BODY}`} data-calc-lede>
            Type what you would pay, what the renovation will cost, what the house should sell for and how long it will take, and pick the state. The calculator shows the profit after every cost, the most you can offer for the profit you want, the cash you need
            to bring, and what is left if the sale comes in lower and the work runs over.
          </p>
        </div>
      </section>

      <section className={`${WRAP} pb-4 pt-4`}>
        <FlipCalculator initial={initial} asOf={asOf} />
        <p className={`mt-8 max-w-[760px] ${BODY}`}>
          No renovation number yet? Price the work job by job in the{" "}
          <Link href="/renovation-cost-estimator" className={LINK}>
            renovation cost estimator
          </Link>{" "}
          and bring the total back here.
        </p>
      </section>

      <section className={`${WRAP} pb-4 pt-12 sm:pt-16`} data-calc-counted>
        <div className="grid grid-cols-1 gap-8 border-t border-[#2c342d] pt-12 lg:grid-cols-[346px_1fr] lg:gap-[45px]">
          <div>
            <p className={EYEBROW}>What is in the answer</p>
            <h2 className={`${H2} mt-3`}>Every cost it counts.</h2>
            <p className="mt-4 text-[14px] leading-relaxed text-[#aeb7aa]">
              The numbers it starts from are typical ones, gathered from public sources. None is a quote. A lender&apos;s term sheet, an escrow company&apos;s fee and the county&apos;s tax bill always win.
            </p>
          </div>
          <dl className="grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-2">
            {counted.map((c) => (
              <div key={c.name} className="min-w-0 border-b border-[#2c342d] pb-5">
                <dt className="text-[15px] font-semibold text-[#f3f3ed]">{c.name}</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">{c.text}</dd>
              </div>
            ))}
            <div className="min-w-0 border-b border-[#2c342d] pb-5">
              <dt className="text-[15px] font-semibold text-[#f3f3ed]">What it leaves out</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-[#c9cec6]">
                <ul className="list-disc space-y-1.5 pl-5 marker:text-[#6b766b]" data-calc-left-out>
                  {leftOut.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className={`${WRAP} pb-4 pt-12 sm:pt-16`} data-calc-how>
        <div className="border-t border-[#2c342d] pt-12">
          <p className={EYEBROW}>How it works it out</p>
          <h2 className={`${H2} mt-3 max-w-[720px]`}>Three numbers, and how each is found.</h2>
          <div className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-3">
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-[#f3f3ed]">Profit</h3>
              <p className={`mt-2 ${BODY}`}>The resale value less every cost: the house, the work and its reserve, buying, the loan, holding and selling. It is before income tax.</p>
            </div>
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-[#f3f3ed]">The offer limit</h3>
              <p className={`mt-2 ${BODY}`}>
                The price at which the profit is exactly the profit you want. Several costs depend on the price itself (the loan, its interest and points, the property tax), and the loan has a cap and the fees and taxes come in steps, so
                there is no one-line formula: the calculator looks for the price, narrowing in until it has it. It is rounded down to the dollar.
              </p>
            </div>
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-[#f3f3ed]">The downside</h3>
              <p className={`mt-2 ${BODY}`}>
                The same deal with the resale value 10% lower and the work, with its reserve, 20% higher. The loan stays the one sized on the numbers you expected. &ldquo;One month late&rdquo; adds one more month of holding and
                interest on top.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className={`${WRAP} pb-4 pt-12 sm:pt-16`} data-calc-example>
        <div className="border-t border-[#2c342d] pt-12">
          <p className={EYEBROW}>The example it opens on</p>
          <h2 className={`${H2} mt-3 max-w-[720px]`}>A made-up house, worked through.</h2>
          <div className={`mt-6 max-w-[760px] space-y-4 ${BODY}`}>
            <p>
              A house for {usd(s.price)} that needs {usd(s.rehab)} of work and should sell for {usd(s.resale)}, {s.months} months after you buy it, in Washington, with a loan on the typical terms. The reserve adds {usd(exCosts.reserve)} to the
              work. Buying costs {usd(exCosts.buying)}, the loan {usd(exCosts.loan)}, holding {usd(exCosts.holding)} and selling {usd(exCosts.selling)}. Every cost together is {usd(exCosts.total)}, which leaves a profit of{" "}
              {usd(exCosts.profit)} and needs {usd(ex.live.cashNeeded)} of your own cash.
            </p>
            <p>
              For a {usd(s.target)} profit the offer limit is {usd(ex.offer)}. On the downside the deal still leaves {usd(ex.downside)} at the asking price. Pay the full limit instead, and the expected profit is the {usd(s.target)} you
              asked for, but the downside becomes a loss of {usd(atLimit.downside)}. An offer limit says where the profit you want stops. It does not say the deal is safe at that price.
            </p>
            <p>
              The 70% rule (70% of the resale value, less the repairs) would put the limit for this house at {usd(rule)}. The{" "}
              <Link href="/guides/maximum-allowable-offer" className={LINK}>
                guide to the maximum allowable offer
              </Link>{" "}
              shows where that rule is too careful, and where it lets you pay too much.
            </p>
          </div>
        </div>
      </section>

      <section className={`${WRAP} pb-14 pt-12`}>
        <div className="flex flex-col gap-4 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <div className="min-w-0">
            <h2 className="text-[22px] font-medium tracking-[-0.03em] text-[#f3f3ed] sm:text-[26px]">{realSales ? "The two numbers this calculator cannot give you." : "The number this calculator cannot give you."}</h2>
            <p className={`mt-2 max-w-[640px] ${BODY}`}>
              A RenoFlip analysis prices the renovation from a listing&apos;s photos, room by room,{" "}
              {realSales ? "estimates the resale value from sold homes where they can be found, and works the same deal math on both." : "and works the same deal math on it."} With an account, My numbers keeps your own lender,
              closing and holding costs for every deal.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
            <Link href={into("/app/analyze")} className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-calc-start>
              {startLabel}
            </Link>
            <Link href="/sample-property-analysis" className="inline-flex min-h-[50px] items-center justify-center rounded-[7px] border border-[#59625a] px-6 text-sm font-medium text-white hover:border-white">
              Sample analysis
            </Link>
          </div>
        </div>
      </section>
    </PublicFrame>
  );
}
