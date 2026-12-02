import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ContactAddress, LegalPageFrame, PolicyLink, Points, type LegalSection } from "@/components/legal/legal-page";
import { REPORT_CREDIT_MONTHS } from "@/lib/plans/settings";
import { legalName } from "@/lib/legal";
import { pageMetadata, publicTitle } from "@/lib/seo/site";
import { ZIP_PASS_DAYS } from "@/lib/billing/zip-pass";

/*
 * The Terms of Service (2026-11-30, reworded for the pricing of 2026-12-01; lib/legal.ts). Every promise in it is what
 * RenoFlip does today: what counts as a
 * used analysis is the counting rule of lib/api/analyze.ts and lib/billing/usage.ts (a run that gives a result, a Find
 * deals home with no photos worked from the repair choice included); a monthly plan is cancelled at the end of its
 * month (lib/billing/stripe.ts portal: at_period_end, no proration); a past-due plan stops 3 days after the first failed
 * payment (lib/billing/rules.ts PAST_DUE_GRACE_MS); a report credit lasts REPORT_CREDIT_MONTHS; only a FULL refund takes
 * back what it paid for, and a dispute takes it back for good and pauses buying until an admin clears it
 * (lib/billing/webhook.ts, checkout.ts); a new price never changes a subscriber's own (BillingPrice), while the monthly
 * plan's allowances are read live (lib/billing/allowance.ts). The owner's choices: no company name yet (FLIP_LEGAL_NAME
 * names one), Washington law, the Standard refund rules. Checked line by line against the code by an independent
 * fact-check (2026-11-30).
 */

export const metadata: Metadata = pageMetadata("/terms", {
  title: publicTitle("Terms of Service"),
  description: "The terms for using RenoFlip: what it is and is not, plans and credits, payments, acceptable use, and the limits of our liability.",
});

/** The sections; `operator` is the business behind RenoFlip when FLIP_LEGAL_NAME names one (lib/legal.ts legalName). */
const sectionsFor = (operator: string | null): LegalSection[] => [
  {
    id: "agreement",
    title: "Agreeing to these terms",
    body: (
      <>
        <p>
          These Terms of Service are an agreement between you and RenoFlip{operator ? <>, operated by {operator}</> : null} (&ldquo;RenoFlip&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) about your use of the
          RenoFlip website, its workspace, its browser button and its bookmark (together, &ldquo;RenoFlip&rdquo; or &ldquo;the service&rdquo;). By creating an account or using the service, you agree to
          them, and to the <PolicyLink page="privacy" /> and the <PolicyLink page="refunds" />, which are part of them. If you do not agree, do not use RenoFlip.
        </p>
      </>
    ),
  },
  {
    id: "who",
    title: "Who can use RenoFlip",
    body: (
      <Points
        items={[
          "You must be at least 18 years old and able to make a binding agreement.",
          "Give true information when you create your account, and keep it up to date.",
          "An account is for one person. Keep your sign-in safe: you are responsible for what is done with your account. Tell us at once if you think someone else has used it.",
          "If you use RenoFlip for a business, you agree to these terms for that business too, and you confirm you may do so.",
        ]}
      />
    ),
  },
  {
    id: "what-it-is",
    title: "What RenoFlip is, and what it is not",
    body: (
      <>
        <p>
          RenoFlip helps you look at houses you might buy, renovate and sell. It reads listing photos and listing details, compares a house with homes sold around it, prices a renovation plan, works out the
          numbers of a deal, and can draw AI concept pictures of a room after the work.
        </p>
        <p>
          <strong>Everything RenoFlip shows is an estimate.</strong> It is not financial, investment, legal, tax, lending or real estate advice, and it is not an appraisal, an inspection or a contractor&apos;s
          quote. The numbers come from public records, listing data, the photos and AI, and they can be wrong, incomplete or out of date. Public records run months behind and do not say what condition a home
          sold in. Photos do not show everything, and the AI can misread them. The renovation prices are typical prices, not a quote for a house. The resale estimate has not yet been measured against
          completed flips. A GO, a hot home or a profit figure is never a promise that a deal will make money.
        </p>
        <p>
          You decide what to buy, what to offer and what to spend. Before you make an offer or commit money, check the comparable sales, the house itself, the work and its costs, your financing and the law
          with the people whose job it is: an inspector, a contractor, a lender, an agent, an appraiser or a lawyer.
        </p>
        <p>
          AI pictures are concepts: they show a possible look, not the house&apos;s condition, hidden problems, a design you can build from, or what it will sell for. A staged picture is marked
          &ldquo;virtually staged&rdquo;. Do not present a RenoFlip picture as a photo of the real house.
        </p>
      </>
    ),
  },
  {
    id: "your-content",
    title: "Your content, and listing content",
    body: (
      <>
        <p>
          You keep the rights you have in what you upload or type into RenoFlip: photos, listing links and text, addresses, prices, your own numbers and your notes (&ldquo;your content&rdquo;). You give us
          permission to use your content only to run the service for you: to store it, to send it to the service providers that process it for us (for example, a photo to our AI providers to read it or to
          draw a picture of it), and to show it back to you. The <PolicyLink page="privacy" /> says who those providers are.
        </p>
        <p>
          Only upload what you have the right to use. Listing photos and descriptions belong to their owners (the listing agent, the photographer or the listing site). RenoFlip reads them to analyze a house
          for you; use what it shows you for your own evaluation of the house, not to publish or resell.
        </p>
        <p>What RenoFlip itself makes (its pages, its engine, its price list and the way it presents results) stays ours. You may save, export and print your own results for your own use.</p>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>Do not, and do not help anyone else to:</p>
        <Points
          items={[
            "copy, scrape or read RenoFlip by automated means, or use it to build a competing data set or service;",
            "resell RenoFlip, its results or its pictures, or share one account among several people;",
            "get around the allowances, limits or payments (for example with several accounts), or use the service in a way that puts an unfair load on it;",
            "upload content you have no right to use, or content that is unlawful, harmful or not about a property;",
            "use the browser button or the bookmark to break a listing site's own rules, or to read pages you could not see yourself;",
            "try to break into, test or disrupt RenoFlip or the accounts of others, or take apart its code, except where the law allows it;",
            "use RenoFlip for anything unlawful, including discrimination in housing.",
          ]}
        />
        <p>We may limit, suspend or close an account that breaks these terms, puts others at risk or exposes us to liability.</p>
      </>
    ),
  },
  {
    id: "plans",
    title: "Plans, allowances and credits",
    body: (
      <>
        <p>
          A new account&apos;s first full analysis is free, once per account, with no card asked for. After that, full analyses are paid: a single listing analysis, bought once, or a paid monthly plan with
          a number of full analyses in each billing cycle (and, where AI pictures are offered, of pictures). There is no free monthly allowance of full analyses. What each gives and costs is shown on our
          Pricing section, in Plan &amp; billing, and at checkout.
        </p>
        <p>
          Searching for homes by ZIP code in Find deals is paid by the ZIP code. An account&apos;s first ZIP code is free, once per account; after that a ZIP code is bought, in Find deals, before it is
          searched. The monthly plan includes a number of ZIP codes in each billing cycle; more are bought one by one. Each open ZIP code also lets a number of its homes be looked at closer (Check homes).
        </p>
        <Points
          items={[
            "A full analysis is used only when a run gives a result. A house from Find deals that has no photos counts too when it is worked out from the repair choice you picked. A run that fails or ends without a result gives the analysis back, so trying it again is not a second charge.",
            "Quick numbers, Find deals searches, reopening a saved report and anything you change afterwards in Deal Studio do not use a full analysis.",
            `A ZIP code opened to your account in Find deals, your free one or one you bought, stays open for ${ZIP_PASS_DAYS} days, for as many searches as you like. Paying for a ZIP code again while it is open adds ${ZIP_PASS_DAYS} days after the ones it has. Find deals reads a limited amount of sold-price data in any 31 days, for everyone together and for each person; where a search could not run for that reason, RenoFlip does not offer the ZIP code for sale at that moment. A search of an open ZIP code can still be refused later while that limit is reached, and its ${ZIP_PASS_DAYS} days keep running meanwhile.`,
            "The monthly plan's analyses, included ZIP codes and pictures are counted over each billing cycle, start again when it renews, and do not carry over. A ZIP code opened from the plan stays open for its days even where they run past the cycle's end.",
            "When an allowance of the plan is used up, nothing more is charged by itself: a further analysis or ZIP code is a separate purchase you choose to make.",
            `A single listing analysis you bought is used one per full analysis, after a plan's own analyses are spent, and an unused one expires ${REPORT_CREDIT_MONTHS} months after you bought it.`,
            "RenoFlip has one daily limit for everyone together. On a very busy day analyses can pause until the next day, paid ones included.",
            "We may change the free first analysis and the free ZIP code, and what the monthly plan, a single listing analysis and a ZIP code give, at any time. A change to the monthly plan's allowances applies to subscribers from the moment it is made. A price change applies only to new subscriptions and purchases; single analyses already bought keep what they gave, and ZIP codes already open stay open until their day.",
          ]}
        />
      </>
    ),
  },
  {
    id: "payments",
    title: "Payments and billing",
    body: (
      <>
        <Points
          items={[
            "Payments are taken by Stripe. RenoFlip never sees or stores your full card number. Prices are in US dollars, and the price you pay is the one shown at checkout.",
            "The monthly plan renews automatically each billing cycle (a month, from the day you subscribed), and charges your card until you cancel it.",
            <>
              You can cancel the monthly plan at any time in <Link href="/app/billing" className="font-semibold text-[#b9411d] underline underline-offset-2">Plan &amp; billing</Link>. It then runs to the end of the
              billing cycle you paid for and does not renew.
            </>,
            "If a renewal cannot be charged, the plan stops working 3 days after the first failed payment, even while Stripe tries the card again. It works again once the renewal is paid, and if all of Stripe's retries fail, the plan ends.",
            "If we change the price of the plan, the new price applies only to new subscriptions: your own subscription keeps the price you subscribed at.",
            <>
              We refund through Stripe, as the <PolicyLink page="refunds" /> says. A refund of a single listing analysis in full takes back what of it is unused; a full refund of a ZIP-code payment closes every ZIP code it opened; a full refund of the plan&apos;s current
              billing cycle ends that cycle at once and stops the plan; a refund of an earlier cycle, or of part of a payment, changes nothing in RenoFlip.
            </>,
            "If you dispute a charge with your bank, what that payment bought is taken back for good (for the plan's current billing cycle, the plan is stopped at Stripe), and buying stays paused until we have reviewed it by hand. Please write to us first: most problems are quicker to fix that way.",
          ]}
        />
      </>
    ),
  },
  {
    id: "availability",
    title: "Changes to the service",
    body: (
      <p>
        We work to keep RenoFlip running, but it may sometimes be slow or unavailable, and features may change, be added or be removed. The services RenoFlip relies on (listing sites, data providers, AI
        providers) can change or stop without notice, and some features can stop working when they do. We are not responsible for a delay or a loss caused by that, or by anything else outside our reasonable
        control.
      </p>
    ),
  },
  {
    id: "third-parties",
    title: "Other services and sites",
    body: (
      <p>
        RenoFlip links to, and reads from, sites and services run by others: listing sites, Stripe, Google sign-in and map providers among them. Their own terms and policies apply to them, and we are not
        responsible for their content or what they do.
      </p>
    ),
  },
  {
    id: "disclaimers",
    title: "Disclaimers",
    body: (
      <p>
        RenoFlip is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the fullest extent the law allows, we make no warranties of any kind, express or implied, including warranties of
        merchantability, fitness for a particular purpose, accuracy and non-infringement, and we do not promise that the service or its results will be accurate, complete, uninterrupted or free of errors.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Limitation of liability",
    body: (
      <>
        <p>
          To the fullest extent the law allows, RenoFlip will not be liable for any indirect, incidental, special, consequential or punitive damages, or for any lost profits, lost savings, lost data or
          losses from a purchase, sale, renovation, loan or other decision, even if we were told they were possible.
        </p>
        <p>
          Our total liability for any claim about RenoFlip or these terms is limited to the amount you paid RenoFlip in the 12 months before the event that gave rise to the claim.
        </p>
        <p>Some places do not allow some of these limits. Where that is so, they apply only as far as the law allows.</p>
      </>
    ),
  },
  {
    id: "indemnity",
    title: "Your responsibility for claims",
    body: (
      <p>
        You agree to defend and hold RenoFlip harmless from claims, losses and costs (including reasonable lawyers&apos; fees) brought by others that come from your content, your misuse of RenoFlip or your
        breaking these terms or the law.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Ending your use",
    body: (
      <p>
        You may stop using RenoFlip at any time. Deleting your sign-in under Manage account does not delete what RenoFlip keeps or cancel a plan. To have everything deleted, write to <ContactAddress />{" "}
        from your account&apos;s email (the <PolicyLink page="privacy" /> says what that covers); cancel a monthly plan in Plan &amp; billing first. We may suspend or close an account as section 5 says.
        The sections on your content, disclaimers, liability, claims and the law stay in force after an account is closed.
      </p>
    ),
  },
  {
    id: "law",
    title: "The law and disputes",
    body: (
      <p>
        These terms are governed by the laws of the State of Washington, United States, without regard to its rules on conflicts of law. Any dispute about RenoFlip or these terms will be decided only in
        the state or federal courts located in King County, Washington, and you and we agree to their jurisdiction. Nothing here takes away a right that the law of the place where you live gives you and
        that cannot be given up by agreement.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may change these terms. When we do, we change the date at the top of this page, and when a change matters we tell you on the site or by email before it applies to you. If you keep using RenoFlip
        after a change applies, you accept the new terms. If you do not, stop using RenoFlip and cancel any plan.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        Questions about these terms: <ContactAddress />.
      </p>
    ),
  },
];

export default async function TermsPage() {
  // The contact address and the business name are read from the settings as they are now, on each request.
  await connection();
  return (
    <LegalPageFrame
      page="terms"
      intro={
        <p>
          These are the rules for using RenoFlip. Please read them: they say what RenoFlip is and is not, what you pay for and how, and the limits of our responsibility. In short: RenoFlip gives
          estimates, not advice, and you check every number before you offer.
        </p>
      }
      sections={sectionsFor(legalName())}
    />
  );
}
