import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ContactAddress, LegalPageFrame, PolicyLink, Points, type LegalSection } from "@/components/legal/legal-page";
import { REPORT_CREDIT_MONTHS } from "@/lib/plans/settings";
import { CREDIT_REFUND_DAYS } from "@/lib/legal";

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
 * line against the code by an independent fact-check (2026-11-30).
 */

export const metadata: Metadata = {
  title: "Refund Policy",
  description: "How cancelling and refunds work for RenoFlip's monthly plan and single reports.",
  alternates: { canonical: "/refunds" },
};

const sections: LegalSection[] = [
  {
    id: "plan",
    title: "The monthly plan",
    body: (
      <Points
        items={[
          <>
            You can cancel at any time in <Link href="/app/billing" className="font-semibold text-[#b9411d] underline underline-offset-2">Plan &amp; billing</Link>. The plan keeps working until the end of
            the month you paid for, and then it does not renew.
          </>,
          "A month that has started is not refunded, whether or not you used its analyses. To avoid the next charge, cancel before the plan renews.",
          "Analyses you did not use in a month do not carry over, and are not refunded.",
        ]}
      />
    ),
  },
  {
    id: "reports",
    title: "Single reports",
    body: (
      <Points
        items={[
          `A single report none of whose report credits has been used is refunded in full if you ask within ${CREDIT_REFUND_DAYS} days of buying it.`,
          "A single report whose credits have been used, in part or in full, is not refunded.",
          `Unused report credits expire ${REPORT_CREDIT_MONTHS} months after you bought them, and are not refunded after they expire.`,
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
          "A refund of a single report in full takes back its unused report credits, so they can no longer be used.",
          "A full refund of the plan's current month ends that month at once and stops the plan.",
          "A refund of an earlier month changes nothing in RenoFlip.",
          "If you dispute a charge with your bank instead of asking us, what that payment bought is taken back for good (for the plan's current month, the plan is stopped at Stripe), and buying stays paused until we have reviewed it by hand. Please write to us first: it is quicker.",
        ]}
      />
    ),
  },
  {
    id: "law",
    title: "Your rights under the law",
    body: (
      <p>
        Nothing in this policy takes away a right to a refund that the law gives you. The <PolicyLink page="terms" /> say more about plans, report credits and payments.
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
          RenoFlip&apos;s free plan needs no card. This page is about what you pay for: the monthly plan and single reports. In short: cancel any time, a started month is not refunded, an unused single
          report is refunded within {CREDIT_REFUND_DAYS} days, and mistakes are always put right.
        </p>
      }
      sections={sections}
    />
  );
}
