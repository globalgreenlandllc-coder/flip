import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ContactAddress, LegalPageFrame, PolicyLink, Points, type LegalSection } from "@/components/legal/legal-page";
import { REPORT_CREDIT_MONTHS } from "@/lib/plans/settings";
import { CREDIT_REFUND_DAYS } from "@/lib/legal";

/*
 * The Refund Policy (2026-11-30; lib/legal.ts), the owner's "Standard" choice: the monthly plan can be cancelled any time
 * and runs to the end of the paid month, with no refund for a month started; an unused single analysis credit is
 * refunded on request within 14 days of buying it; double charges and billing mistakes are always refunded. What a
 * refund does is what lib/billing/webhook.ts does: a full refund of a credit's payment takes back its unused credit; a
 * full refund of the plan's current month ends that month and stops the plan; a dispute does the same and stops buying
 * until it is cleared; a second plan bought by mistake is cancelled and its first payment refunded by itself.
 */

export const metadata: Metadata = {
  title: "Refund Policy",
  description: "How cancelling and refunds work for RenoFlip's monthly plan and single analysis credits.",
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
    id: "credits",
    title: "Single analysis credits",
    body: (
      <Points
        items={[
          `An unused credit is refunded in full if you ask within ${CREDIT_REFUND_DAYS} days of buying it.`,
          "A credit that has been used for an analysis is not refunded.",
          `An unused credit expires ${REPORT_CREDIT_MONTHS} months after you bought it, and is not refunded after it expires.`,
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
          Write to <ContactAddress inline /> from the email of your RenoFlip account, with the date and amount of the charge. We answer within a few business days.
        </p>
        <p>
          Refunds go back to the card you paid with, through Stripe. Your bank decides when it shows on your statement; it usually takes 5 to 10 business days.
        </p>
      </>
    ),
  },
  {
    id: "effect",
    title: "What a refund changes",
    body: (
      <Points
        items={[
          "A refunded credit is taken back from your account, so it can no longer be used.",
          "A full refund of the plan's current month ends that month at once and stops the plan.",
          "If you dispute a charge with your bank instead of asking us, what it paid for is taken back while the dispute is open, and you cannot buy again until it is settled. Please write to us first: it is quicker.",
        ]}
      />
    ),
  },
  {
    id: "law",
    title: "Your rights under the law",
    body: (
      <p>
        Nothing in this policy takes away a right to a refund that the law gives you. The <PolicyLink page="terms" /> say more about plans, credits and payments.
      </p>
    ),
  },
];

export default async function RefundsPage() {
  // The contact address and the business name are read from the settings as they are now, on each request.
  await connection();
  return (
    <LegalPageFrame
      page="refunds"
      intro={
        <p>
          RenoFlip&apos;s free plan needs no card. This page is about what you pay for: the monthly plan and single analysis credits. In short: cancel any time, a started month is not refunded, an
          unused credit is refunded within {CREDIT_REFUND_DAYS} days, and mistakes are always put right.
        </p>
      }
      sections={sections}
    />
  );
}
