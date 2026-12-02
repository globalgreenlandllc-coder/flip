import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ContactAddress, LegalPageFrame, PolicyLink, Points, type LegalSection } from "@/components/legal/legal-page";
import { REPORT_CREDIT_MONTHS } from "@/lib/plans/settings";
import { CREDIT_REFUND_DAYS } from "@/lib/legal";
import { pageMetadata, publicTitle } from "@/lib/seo/site";
import { ZIP_PASS_DAYS } from "@/lib/billing/zip-pass";

/*
 * The Refund Policy (2026-11-30; lib/legal.ts), the owner's "Standard" choice: the monthly plan can be cancelled any time
 * and runs to the end of the paid month, with no refund for a month started; an unused single report is refunded on
 * request within 14 days of buying it (a refund we make in Stripe); double charges and billing mistakes are always
 * refunded. What a refund does is what lib/billing/webhook.ts does, and only for a refund IN FULL (a part refund is
 * ignored): a single report's payment refunded takes back its unused report credits; the plan's current month refunded
 * ends that month and stops the plan; an earlier month refunded changes nothing. A dispute takes back what it paid for
 * for good and pauses buying until an admin clears it by hand (checkout.ts). A second plan bought by mistake is
 * cancelled and its first payment refunded by itself. A single report gives 1 to 20 report credits (settings.ts), so a
 * partly used one is not refunded: the code has no part refund that takes back some of its credits. Checked line by
 * line against the code by an independent fact-check (2026-11-30). Reworded for the pricing of 2026-12-01: the first
 * full analysis free once per account, a single listing analysis (still "report" in the code), the plan per billing
 * cycle; a run that fails gives its analysis back (lib/usage/limits.ts countsToward, lib/billing/usage.ts).
 */

export const metadata: Metadata = pageMetadata("/refunds", {
  title: publicTitle("Refund Policy"),
  description: "How cancelling and refunds work for RenoFlip's monthly plan, single listing analyses and ZIP codes in Find deals.",
});

const sections: LegalSection[] = [
  {
    id: "plan",
    title: "The monthly plan",
    body: (
      <Points
        items={[
          <>
            You can cancel at any time in <Link href="/app/billing" className="font-semibold text-[#b9411d] underline underline-offset-2">Plan &amp; billing</Link>. The plan keeps working until the end of
            the billing cycle you paid for, and then it does not renew.
          </>,
          "A billing cycle that has started is not refunded, whether or not you used its analyses. To avoid the next charge, cancel before the plan renews.",
          "Analyses, included ZIP codes and pictures you did not use in a billing cycle do not carry over, and are not refunded.",
        ]}
      />
    ),
  },
  {
    id: "reports",
    title: "Single listing analyses",
    body: (
      <Points
        items={[
          `A single listing analysis you bought and have not used is refunded in full if you ask within ${CREDIT_REFUND_DAYS} days of buying it.`,
          "One that has been used, in part or in full, is not refunded.",
          `An unused single listing analysis expires ${REPORT_CREDIT_MONTHS} months after you bought it, and is not refunded after it expires.`,
          "Your first full analysis is free: there is nothing to refund for it.",
        ]}
      />
    ),
  },
  {
    id: "zips",
    title: "ZIP codes in Find deals",
    body: (
      <Points
        items={[
          "What you pay for is the search of a ZIP code, not a result. Once a search of a ZIP code you paid for has worked, that payment is not refunded, even if the search found no deals.",
          "If a ZIP code you paid for could not be searched because of an error on our side, and no search of it has worked since, we refund what you paid for it when you ask. RenoFlip records each ZIP code's first search and any search that failed, and Plan & billing shows them.",
          `A ZIP code stays open for ${ZIP_PASS_DAYS} days from when the payment was recorded, or from the end of the days it already had. Days that ran out are not refunded or added back.`,
          "Check the ZIP code before you pay: one typed wrong is a ZIP code like any other.",
          "Your first ZIP code is free: there is nothing to refund for it.",
        ]}
      />
    ),
  },
  {
    id: "mistakes",
    title: "Mistakes are always refunded",
    body: (
      <>
        <p>
          If you were charged twice, charged after you cancelled, charged the wrong amount, or charged by any other billing mistake, we refund the charge in full, whenever you tell us. If you pay for a second
          monthly plan by mistake (for example in two browser tabs), RenoFlip cancels the second one and refunds it by itself.
        </p>
      </>
    ),
  },
  {
    id: "how",
    title: "How to ask for a refund",
    body: (
      <>
        <p>
          Write to <ContactAddress /> from the email of your RenoFlip account, with the date and amount of the charge. We answer within a few business days.
        </p>
        <p>We make refunds through Stripe, back to the card you paid with. Your bank decides when a refund shows on your statement; it usually takes 5 to 10 business days.</p>
      </>
    ),
  },
  {
    id: "effect",
    title: "What a refund changes",
    body: (
      <Points
        items={[
          "A refund of a single listing analysis in full takes back what of it is unused, so it can no longer be used.",
          "A full refund of a payment for ZIP codes closes every ZIP code it opened. If you had paid for the same ZIP code twice, the other payment's days start at once. A refund of part of a payment (one ZIP code of several) changes nothing in RenoFlip.",
          "A full refund of the plan's current billing cycle ends that cycle at once and stops the plan. ZIP codes opened from that cycle's allowance close with it; ones you bought, and your free one, do not.",
          "A refund of an earlier billing cycle changes nothing in RenoFlip.",
          "If you dispute a charge with your bank instead of asking us, what that payment bought is taken back for good (for the plan's current billing cycle, the plan is stopped at Stripe), and buying stays paused until we have reviewed it by hand. Please write to us first: it is quicker.",
        ]}
      />
    ),
  },
  {
    id: "law",
    title: "Your rights under the law",
    body: (
      <p>
        Nothing in this policy takes away a right to a refund that the law gives you. The <PolicyLink page="terms" /> say more about plans, single listing analyses, ZIP codes and payments.
      </p>
    ),
  },
];

export default async function RefundsPage() {
  // An override of the contact address and the business name are read from the settings as they are now, on each request.
  await connection();
  return (
    <LegalPageFrame
      page="refunds"
      intro={
        <p>
          Your first full analysis on RenoFlip is free and needs no card. This page is about what you pay for: the monthly plan, single listing analyses and ZIP codes in Find deals. In short: cancel
          any time, a started billing cycle is not refunded, an unused single listing analysis is refunded within {CREDIT_REFUND_DAYS} days, a ZIP code search that worked is paid for even if it
          found no deals, one that failed by our error is refunded, and mistakes are always put right.
        </p>
      }
      sections={sections}
    />
  );
}
