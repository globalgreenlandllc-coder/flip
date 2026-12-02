import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { TYPICAL_MONEY } from "@/lib/engine/money";
import { planSettings } from "@/lib/plans/store";
import { withReturn } from "@/lib/auth/return-to";
import { SEVENTY_RULE, flipCalc, limitMoves, ruleComparisons, startInput } from "@/lib/public/flip-calc";
import { isPublished, pageMetadata, publicPage, publicTitle } from "@/lib/seo/site";
import { articleNode, breadcrumbNode, graph } from "@/lib/seo/json-ld";
import { JsonLd } from "@/components/seo/json-ld";
import { PublicFrame, WRAP } from "@/components/public/public-frame";

/*
 * /guides/maximum-allowable-offer: what the most to offer on a flip is, why the 70% rule is a shortcut, and how the
 * limit is really found (2026-12-02, the owner's SEO brief). An article, not a tool: the tool is
 * /house-flipping-calculator, and every figure here is worked by that calculator's own function
 * (lib/public/flip-calc.ts) when the page is read, on the typical numbers. Nothing in the tables is typed: the three
 * made-up houses are inputs (GUIDE_HOUSES), and which way the rule misses on each, and by how much, is what the engine
 * says (a test holds the directions the text states).
 *
 * The 70% rule is described as what it is, a common rule of thumb; no source is cited for it and no claim is made
 * about who uses it or what flippers do. RenoFlip's own limit is described as it is found (lib/engine/money.ts solveOffer): the
 * price at which the profit equals the target, searched for because several costs depend on the price.
 *
 * Written by RenoFlip as an organisation: no author is named, because none is to be invented.
 */

const PATH = "/guides/maximum-allowable-offer";
const PUBLISHED = "2026-12-02";
const HEADLINE = "Maximum allowable offer: the most you can pay for a flip and still make your profit";
const TITLE = publicTitle("Maximum Allowable Offer (MAO): How to Work It Out, Cost by Cost");
const DESCRIPTION = "What the maximum allowable offer on a house flip is, why the 70% rule is only a shortcut, and how the real limit comes from the resale value, the renovation, the loan, the months and the selling costs. With a worked example.";

export const metadata: Metadata = pageMetadata(PATH, { title: TITLE, description: DESCRIPTION });

const H2 = "mt-14 text-balance text-[26px] font-medium leading-[1.14] tracking-[-0.04em] text-[#f3f3ed] sm:text-[32px]";
const P = "mt-4 text-[16px] leading-[1.7] text-[#c9cec6]";
const LINK = "font-medium text-[#ffbe95] underline underline-offset-2 hover:text-white";
const TH = "px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-[#aeb7aa]";
const TD = "px-4 py-3 align-top";
const TABLE = "mt-6 overflow-x-auto rounded-[14px] border border-[#2c362d] bg-[#161c17]";

const usd = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : "+"}${usd(n)}`;
const pct = (n: number, digits = 1) => `${+(n * 100).toFixed(digits)}%`;
const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

export default async function MaximumOfferGuide() {
  if (!isPublished(PATH)) notFound();
  const [{ userId }, plans] = await Promise.all([auth(), planSettings()]);
  const signedIn = Boolean(userId);
  const asOf = new Date().toISOString().slice(0, 10);
  const changed = publicPage(PATH)?.changed ?? PUBLISHED;
  const into = (path: "/app/analyze") => (signedIn ? path : withReturn("/sign-up", path));
  const startLabel = signedIn ? "Analyze a house" : plans.free.first > 0 ? "Analyze one listing free" : "Create an account";

  const m = TYPICAL_MONEY;
  const s = startInput();
  const ex = flipCalc(s, asOf);
  // The example paid for at its own limit: the lines then come to the resale less the profit wanted.
  const atLimit = flipCalc({ ...s, price: ex.offer }, asOf);
  // Its table as a result shows it (lib/engine/shown.ts): whole dollars that add up, resale less the total is the profit.
  const at = atLimit.shown;
  const lines: { name: string; note: string; amount: number }[] = [
    { name: "Purchase price", note: "The offer limit itself", amount: at.purchase },
    { name: "Renovation, with its reserve", note: `${usd(s.rehab)} of work and a ${pct(s.reserve)} reserve`, amount: at.rehab },
    { name: "What the lender charges", note: "Interest, points, fees and draw fees", amount: at.money?.lender.total ?? 0 },
    { name: "Buying", note: "Escrow, title and recording, inspection", amount: at.money?.buy.total ?? 0 },
    { name: "Holding", note: `Property tax, insurance and utilities for ${s.months} months`, amount: at.money?.hold.total ?? 0 },
    { name: "Selling", note: "Commission, the tax on the sale, escrow, the owner's title policy", amount: at.money?.sell.total ?? 0 },
  ];
  const total = at.total;
  const houses = ruleComparisons(asOf);
  const cheaper = houses.find((h) => h.id === "cheaper")!;
  const example = houses.find((h) => h.id === "example")!;
  const dearer = houses.find((h) => h.id === "dearer")!;
  const moves = limitMoves(asOf);
  const rehabMove = moves.find((x) => x.id === "rehab")!;
  const target = usd(s.target);

  return (
    <PublicFrame path={PATH} crumb="Maximum allowable offer" signedIn={signedIn}>
      <JsonLd data={graph([articleNode({ path: PATH, headline: HEADLINE, description: DESCRIPTION, published: PUBLISHED, modified: changed }), breadcrumbNode([{ name: "Maximum allowable offer", path: PATH }])])} />

      <article className={`${WRAP} pb-10 pt-10 sm:pt-14`} data-guide="mao">
        <div className="mx-auto max-w-[780px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aeb7aa] sm:text-[12px]">Guide · House flipping</p>
          <h1 className="mt-4 text-balance text-[34px] font-medium leading-[1.1] tracking-[-0.045em] text-[#f3f3ed] sm:text-[48px]" data-guide-title>
            {HEADLINE}
          </h1>
          <p className="mt-4 text-sm text-[#8f988f]" data-guide-date>
            By RenoFlip · Updated {longDate(changed)} · Every figure is worked by the{" "}
            <Link href="/house-flipping-calculator" className="underline underline-offset-2 hover:text-white">
              flip calculator
            </Link>{" "}
            on made-up houses
          </p>

          <p className={`${P} mt-8 text-[18px] text-[#e5e7e0]`} data-guide-answer>
            The maximum allowable offer (MAO) is the highest price you can pay for a house and still be left with the profit you want after the renovation, the loan, the months you hold it and the cost of selling it. It is not a
            percentage. It is the answer to one question: at what price does the resale value, less every cost, leave exactly my profit?
          </p>

          <h2 className={H2}>The 70% rule, and what it hides</h2>
          <p className={P}>
            A common rule of thumb is the 70% rule: pay no more than {pct(SEVENTY_RULE, 0)} of what the house will sell for after the work, less the cost of the work. A house that will sell for {usd(example.resale)} and needs{" "}
            {usd(example.rehab)} of work gets a limit of {usd(example.rule)}.
          </p>
          <p className={P}>
            The rule is quick, and that is all it is. The {pct(1 - SEVENTY_RULE, 0)} it keeps back has to pay for everything that is not the house and the work (buying, the loan, holding, selling) and still leave your profit. But the profit
            you need is a number of dollars, not a share: {target} is {pct(s.target / cheaper.resale, 0)} of a {usd(cheaper.resale)} resale value and {pct(s.target / dearer.resale, 0)} of a {usd(dearer.resale)} one. And some of the costs (a
            lender&apos;s fees, title and recording, utilities) are the same dollars on a small house as on a large one.
          </p>
          <p className={P}>
            Here are three made-up houses, each worked both ways: by the rule, and cost by cost for a {target} profit with a loan on typical terms.
          </p>

          <div className={TABLE}>
            <table className="w-full min-w-[640px] border-collapse text-sm" data-guide-houses>
              <caption className="sr-only">Three houses by the 70% rule and by itemised costs</caption>
              <thead>
                <tr className="border-b border-[#2c362d]">
                  <th scope="col" className={TH}>
                    House
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    70% rule
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Limit for a {target} profit
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Profit if you pay the rule&apos;s price
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2c362d]">
                {houses.map((h) => (
                  <tr key={h.id} data-guide-house={h.id}>
                    <th scope="row" className={`${TD} text-left font-normal`}>
                      <span className="block font-semibold text-[#f3f3ed]">{h.name}</span>
                      <span className="block text-xs text-[#8f988f]">
                        Sells for {usd(h.resale)} · {usd(h.rehab)} of work · {h.months} months
                      </span>
                    </th>
                    <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#e5e7e0]`}>{usd(h.rule)}</td>
                    <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#ff9b6e]`}>{h.limit > 0 ? usd(h.limit) : "None"}</td>
                    <td className={`${TD} tabular whitespace-nowrap text-right font-semibold ${h.profitAtRule < s.target ? "text-[#f3c77b]" : "text-[#8fe0ad]"}`}>{usd(h.profitAtRule)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className={P} data-guide-cheaper>
            On the cheaper house the rule says {usd(cheaper.rule)}, which is {usd(cheaper.rule - cheaper.limit)} more than the price that leaves {target}. Pay it and you make {usd(cheaper.profitAtRule)}. The rule&apos;s 30% is{" "}
            {usd(cheaper.thirty)}, and the costs besides the house and the work come to {usd(cheaper.otherCosts)} of it before a dollar of profit.
          </p>
          <p className={P} data-guide-dearer>
            On the dearer house it errs the other way. The rule stops at {usd(dearer.rule)}; the costs leave {target} at any price up to {usd(dearer.limit)}. Follow the rule and you would walk away from a deal you could have bought for{" "}
            {usd(dearer.limit - dearer.rule)} more.
          </p>
          <p className={P}>The rule did not get one house right and two wrong. It is a different question each time, and it only looks like the same one.</p>

          <h2 className={H2}>The costs that decide it</h2>
          <p className={P}>A real limit counts each cost for what it is. They fall into four kinds, and it matters which kind a cost is.</p>
          <ul className="mt-5 space-y-4 text-[16px] leading-[1.7] text-[#c9cec6]" data-guide-costs>
            <li>
              <strong className="font-semibold text-[#f3f3ed]">Costs that follow the resale value.</strong> The agents&apos; commission ({pct(m.sell.commission, 2)} in these examples), the tax on the sale (Washington&apos;s excise tax in these
              examples; a transfer tax where your state has one), the owner&apos;s title policy. A higher resale value raises them all.
            </li>
            <li>
              <strong className="font-semibold text-[#f3f3ed]">Costs that follow the price you pay.</strong> The loan is sized on the price ({pct(m.lender.purchaseShare)} of it here, plus {pct(m.lender.rehabShare)} of the renovation), so its interest and its points
              ({pct(m.lender.points, 2)}) rise with the price, until the lender&apos;s cap of {pct(m.lender.resaleCap)} of the resale value holds the loan. So does the property tax. The price you are solving for is inside the costs, and with a
              cap on the loan and taxes that come in bands, the limit is found by trying prices, not read off a formula.
            </li>
            <li>
              <strong className="font-semibold text-[#f3f3ed]">Costs that follow time.</strong> Interest ({pct(m.lender.rate, 2)} a year here), property tax, insurance and utilities are paid every month from the day you buy to the day you
              sell, not only while the work goes on.
            </li>
            <li>
              <strong className="font-semibold text-[#f3f3ed]">Costs that barely move.</strong> A lender&apos;s fees, the escrow fee, title and recording, an inspection. Small on a large house, heavy on a small one.
            </li>
          </ul>
          <p className={P}>
            And one that is easy to forget: the reserve. The first figure written down for a renovation is an estimate, so these examples add {pct(m.reserve)} to the work before anything else is counted.
          </p>

          <h2 className={H2}>A worked example</h2>
          <p className={P}>
            The example house sells for {usd(s.resale)} after {usd(s.rehab)} of work and {s.months} months, in Washington. For a {target} profit its limit is {usd(ex.offer)}. Here is the deal at exactly that price. Every line is a cost; what
            is left at the bottom is the profit that was asked for.
          </p>
          <div className={TABLE}>
            <table className="w-full border-collapse text-sm" data-guide-example>
              <caption className="sr-only">The example house bought at its offer limit: every cost, the resale value and the profit</caption>
              <tbody className="divide-y divide-[#2c362d]">
                {lines.map((l) => (
                  <tr key={l.name} data-guide-line>
                    <th scope="row" className={`${TD} text-left font-normal`}>
                      <span className="block text-[#f3f3ed]">{l.name}</span>
                      <span className="block text-xs text-[#8f988f]">{l.note}</span>
                    </th>
                    <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#e5e7e0]`}>{usd(l.amount)}</td>
                  </tr>
                ))}
                <tr className="bg-[#1b231d]">
                  <th scope="row" className={`${TD} text-left font-semibold text-[#f3f3ed]`}>
                    All costs
                  </th>
                  <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#f3f3ed]`} data-guide-total>
                    {usd(total)}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className={`${TD} text-left font-normal text-[#f3f3ed]`}>
                    Resale value
                  </th>
                  <td className={`${TD} tabular whitespace-nowrap text-right font-semibold text-[#e5e7e0]`}>{usd(at.resale)}</td>
                </tr>
                <tr className="bg-[#1b231d]">
                  <th scope="row" className={`${TD} text-left font-semibold text-[#f3f3ed]`}>
                    Profit <span className="font-normal text-[#8f988f]">before tax</span>
                  </th>
                  <td className={`${TD} tabular whitespace-nowrap text-right text-[18px] font-semibold text-[#8fe0ad]`} data-guide-profit>
                    {usd(at.profit)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[#8f988f]">
            The limit is rounded down to the dollar, so the profit can be a dollar or two over the target. The loan, tax and fee figures are typical ones for a house in Washington, not quotes; the calculator has each line, for any state.
          </p>

          <h2 className={H2}>What moves the limit</h2>
          <p className={P}>The same example, with one thing changed at a time. This is the table to look at before you argue about the price.</p>
          <div className={TABLE}>
            <table className="w-full border-collapse text-sm" data-guide-moves>
              <caption className="sr-only">What one change does to the example&apos;s offer limit</caption>
              <thead>
                <tr className="border-b border-[#2c362d]">
                  <th scope="col" className={TH}>
                    Change
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    The limit moves by
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2c362d]">
                {moves.map((x) => (
                  <tr key={x.id} data-guide-move={x.id}>
                    <th scope="row" className={`${TD} text-left font-normal text-[#f3f3ed]`}>
                      {x.change}
                    </th>
                    <td className={`${TD} tabular whitespace-nowrap text-right font-semibold ${x.moves < 0 ? "text-[#ff9c8a]" : "text-[#8fe0ad]"}`}>{signed(x.moves)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={P}>
            Two things stand out. {usd(10_000)} more renovation lowers the limit by {usd(-rehabMove.moves)}, more than the {usd(10_000)} itself, because the reserve rides on it and, when the renovation is financed, so does the loan. And a
            month is not free: every month you add comes straight out of what you can pay.
          </p>

          <h2 className={H2}>The limit is not the safe price</h2>
          <p className={P} data-guide-safe>
            The limit is where the profit you want stops, if everything goes as planned. Take the example again at its limit of {usd(ex.offer)}: if the house sells for 10% less than expected and the work runs 20% over, the{" "}
            {target} becomes a loss of {usd(atLimit.downside)}. Bought at the asking price of {usd(s.price)} instead, the same bad day still leaves {usd(ex.downside)}.
          </p>
          <p className={P}>
            So work the limit, then work the bad day. An offer under the limit by enough to survive a lower sale and a dearer job is a better number to bring to the table than the limit itself.
          </p>

          <h2 className={H2}>Work your own</h2>
          <p className={P}>
            The{" "}
            <Link href="/house-flipping-calculator" className={LINK}>
              flip calculator
            </Link>{" "}
            does all of this on your own numbers: it finds the limit for the profit you want, lists every cost, and runs the bad day. It is free and needs no account. If you do not have a renovation figure yet, the{" "}
            <Link href="/renovation-cost-estimator" className={LINK}>
              renovation cost estimator
            </Link>{" "}
            prices the work job by job, and the{" "}
            <Link href="/sample-property-analysis" className={LINK}>
              sample analysis
            </Link>{" "}
            shows a whole deal worked through.
          </p>
          <p className={P}>
            What no calculator can do is tell you whether the two numbers you typed are right. Those are the resale value and the cost of the work, and every figure on this page follows from them. Check them against sold homes and a
            contractor&apos;s bid before you offer.
          </p>

          <div className="mt-12 flex flex-col gap-4 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] px-6 py-7 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <p className="min-w-0 text-[18px] font-medium tracking-[-0.02em] text-[#f3f3ed]">Have a house in mind?</p>
            <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
              <Link href="/house-flipping-calculator" className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-guide-calc>
                Open the calculator
              </Link>
              <Link href={into("/app/analyze")} className="inline-flex min-h-[50px] items-center justify-center rounded-[7px] border border-[#59625a] px-6 text-sm font-medium text-white hover:border-white" data-guide-start>
                {startLabel}
              </Link>
            </div>
          </div>
        </div>
      </article>
    </PublicFrame>
  );
}
