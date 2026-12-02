import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { lookupWords } from "@/lib/data/lookup-words";
import { picturesSetUp } from "@/lib/pictures/enabled";
import { planSettings } from "@/lib/plans/store";
import { analysesWords, money, pictureLimitsOf, REPORT_CREDIT_MONTHS, type PlanSettings } from "@/lib/plans/settings";
import { planOffer } from "@/lib/plans/offer";
import { billingMode } from "@/lib/billing/me";
import { buying } from "@/lib/billing/rules";
import { CREDIT_REFUND_DAYS, LEGAL } from "@/lib/legal";
import { isPublished, pageMetadata, publicTitle } from "@/lib/seo/site";
import { breadcrumbNode, graph } from "@/lib/seo/json-ld";
import { JsonLd } from "@/components/seo/json-ld";
import { PlanCards } from "@/components/pricing/plan-cards";
import { PublicFrame, WRAP } from "@/components/public/public-frame";

/*
 * /pricing: what RenoFlip costs, on a page of its own (2026-12-02, the owner's SEO brief: someone searching for the
 * price should land on it, not on a part of the home page). The same cards as the home page and the workspace's Plans
 * & pricing, from the same function (lib/plans/offer.ts planOffer) on the settings the server enforces (lib/plans): no
 * price, count or allowance is typed here. "How allowances, searches and estimates work" starts open, since that is
 * what the page is for.
 *
 * What it may say can be bought is `onSale` (a live Stripe key AND the owner's Selling switch, lib/billing/rules.ts):
 * off, the cards say "Opens soon" and the sentences under the heading say what will be sold, not what is. The ZIP-code
 * search is sold since 2026-12-02: its way to buy is Find deals itself, where the ZIP code is named.
 *
 * The terms under the cards (what counts as an analysis, renewal, cancelling, refunds, when a bought analysis expires)
 * are the ones the Terms of Service and the Refund Policy give, with the same numbers from the same constants, and link
 * to them. While buying is not open they say what will be sold and nothing about paying today: no payment is described
 * that nobody can make.
 *
 * Served on each request (the settings are read as they are now), signed in or out.
 */

const PATH = "/pricing";
const TITLE = publicTitle("Pricing: Pay per Listing Analysis or Monthly Plan");

/** The search result's two lines, and the sentence under the heading, in the words of the settings in force. */
function describe(plans: PlanSettings, onSale: boolean): string {
  const free = plans.free.first > 0 ? `Your first ${plans.free.first === 1 ? "listing analysis is" : `${plans.free.first} listing analyses are`} free, with no credit card. ` : "";
  // As the home page's last answer words it: "a single listing analysis is $10", or "… is $10 for 3 full analyses".
  const report = `${money(plans.report.priceCents)}${plans.report.analyses === 1 ? "" : ` for ${analysesWords(plans.report.analyses)}`}`;
  const plan = `${money(plans.plan.priceCents)} for ${analysesWords(plans.plan.analyses)} in each billing cycle`;
  return onSale
    ? `${free}After that, a single listing analysis is ${report}, or the monthly plan is ${plan}. Cancel the monthly plan any time.`
    : `${free}After that RenoFlip will sell a single listing analysis, ${report}, and a monthly plan, ${plan}. Buying is not open yet.`;
}

async function facts() {
  const plans = await planSettings();
  const onSale = buying({ mode: billingMode(), selling: plans.selling, admin: false }).public;
  return { plans, onSale };
}

export async function generateMetadata(): Promise<Metadata> {
  const { plans, onSale } = await facts();
  return pageMetadata(PATH, { title: TITLE, description: describe(plans, onSale) });
}

const H2 = "text-balance text-[26px] font-medium leading-[1.12] tracking-[-0.04em] text-[#f3f3ed] sm:text-[32px]";
const BODY = "text-[15px] leading-relaxed text-[#c9cec6]";
const LINK = "font-medium text-[#ffbe95] underline underline-offset-2 hover:text-white";

export default async function PricingPage() {
  if (!isPublished(PATH)) notFound();
  const { userId } = await auth();
  const signedIn = Boolean(userId);
  const { plans, onSale } = await facts();
  const rentcast = rentcastFromEnv();
  const realSales = rentcast !== null;
  const lookups = rentcast ? lookupWords(rentcast.budget, plans.plan.lookups) : null;
  const pictures = picturesSetUp() ? pictureLimitsOf(plans) : null;
  const offer = planOffer(plans, { signedIn, onSale, realSales, pictures, lookups });
  const n = plans.free.first;
  const reportPrice = money(plans.report.priceCents);
  const planPrice = money(plans.plan.priceCents);

  // What is paid for, and when. Each sentence is one the Terms of Service or the Refund Policy gives; while buying is
  // not open they say what WILL be sold, and nothing about a payment anyone can make today.
  const reportGives = plans.report.analyses === 1 ? "one full analysis" : analysesWords(plans.report.analyses);
  const terms: { title: string; text: React.ReactNode }[] = [
    {
      title: "What counts as an analysis",
      text: "A full analysis is used only when a run gives a result. A run that fails or ends without a result uses nothing. Quick numbers, Find deals searches, reopening a saved result and anything you change afterwards in Deal Studio never use one.",
    },
    {
      title: "The monthly plan",
      text: onSale ? (
        <>
          {planPrice} a month for {analysesWords(plans.plan.analyses)}
          {plans.plan.zips > 0 && realSales ? ` and ${plans.plan.zips} ZIP codes in Find deals` : ""} in each billing cycle. Unused allowances do not carry over, and nothing more is charged by itself when one is used up: a further
          analysis or ZIP code is a separate purchase. It renews each billing cycle until you cancel; cancel any time, and the plan runs to the end of the
          cycle already paid for. A billing cycle that has started is not refunded.
        </>
      ) : (
        <>
          Not open yet. It will be {planPrice} a month for {analysesWords(plans.plan.analyses)}
          {plans.plan.zips > 0 && realSales ? ` and ${plans.plan.zips} ZIP codes in Find deals` : ""} in each billing cycle, with no carry-over of unused allowances, and you will be able to cancel it at any time.
        </>
      ),
    },
    {
      title: "A single analysis",
      text: onSale ? (
        <>
          {reportPrice} for {reportGives}, bought once, with no subscription. It is used only after a plan&apos;s own analyses are spent, and an unused one expires {REPORT_CREDIT_MONTHS} months after you bought it. An unused one is
          refunded on request within {CREDIT_REFUND_DAYS} days of buying it.
        </>
      ) : (
        <>
          Not open yet. It will be {reportPrice} for {reportGives}, bought once, with no subscription.
        </>
      ),
    },
    {
      title: onSale ? "Payments and refunds" : "The rules, in full",
      text: (
        <>
          {onSale ? "Payments are taken by Stripe; RenoFlip never sees or stores your full card number. A billing mistake is always refunded. The full rules are in the " : "Nothing on this page can be bought today. The rules that apply once buying opens are in the "}
          <Link href={LEGAL.refunds} className={LINK}>
            Refund Policy
          </Link>{" "}
          and the{" "}
          <Link href={LEGAL.terms} className={LINK}>
            Terms of Service
          </Link>
          .
        </>
      ),
    },
  ];

  return (
    <PublicFrame path={PATH} crumb="Pricing" signedIn={signedIn}>
      <JsonLd data={graph([breadcrumbNode([{ name: "Pricing", path: PATH }])])} />

      <section className={`${WRAP} pb-4 pt-10 sm:pt-14`}>
        <div className="mx-auto mb-10 max-w-[820px] text-center">
          <h1 className="text-balance text-[38px] font-medium leading-[1.08] tracking-[-0.045em] text-[#f3f3ed] sm:text-[54px]" data-pricing-title>
            RenoFlip pricing
          </h1>
          {/* A heading of its own level: the cards' own headings (h3, h4) follow it, as they follow the home page's h2. */}
          <h2 className="mt-3 text-balance text-[22px] font-medium leading-[1.2] tracking-[-0.03em] text-[#ffbe95] sm:text-[28px]" data-pricing-tagline>
            {n > 0 ? "Start free. Pay for what you analyze next." : "Pay for what you analyze: one listing, or a monthly plan."}
          </h2>
          <p className="mx-auto mt-5 max-w-[640px] text-[16px] leading-relaxed text-[#c9cec6]" data-pricing-page-lede>
            {describe(plans, onSale)}
          </p>
        </div>
        <PlanCards offer={offer} sample={{ href: "/sample-property-analysis", label: "See a sample analysis" }} landing foldOpen />
      </section>

      <section className={`${WRAP} pb-6 pt-10 sm:pt-12`} data-pricing-terms>
        <div className="mx-auto max-w-[920px]">
          <h2 className={H2}>What you pay for, and when</h2>
          <dl className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-2">
            {terms.map((t) => (
              <div key={t.title} className="min-w-0">
                <dt className="text-[16px] font-semibold text-[#f3f3ed]">{t.title}</dt>
                <dd className={`mt-2 ${BODY}`}>{t.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className={`${WRAP} pb-14 pt-10`}>
        <div className="mx-auto flex max-w-[920px] flex-col gap-4 rounded-[17px] border border-[#2f3d30] bg-[#1c2a17] px-6 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-10">
          <div className="min-w-0">
            <h2 className="text-[22px] font-medium tracking-[-0.03em] text-[#f3f3ed] sm:text-[26px]">See what an analysis gives before you pay for one.</h2>
            <p className={`mt-2 ${BODY}`}>The sample is a made-up house worked out by the same engine. It is free to explore and never counts.</p>
          </div>
          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
            <Link href={offer.start.href} className="btn-accent min-h-[50px] justify-center rounded-[7px] px-6" data-pricing-page-start>
              {offer.start.label}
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
