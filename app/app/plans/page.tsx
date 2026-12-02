import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { PlanCards } from "@/components/pricing/plan-cards";
import { Icon } from "@/components/ui/icon";
import { billingMode, buyingFor, myPlan, myUsage } from "@/lib/billing/me";
import { buying } from "@/lib/billing/rules";
import { lookupWords } from "@/lib/data/lookup-words";
import { rentcastFromEnv } from "@/lib/data/house-data";
import { picturesSetUp } from "@/lib/pictures/setup";
import { planOffer } from "@/lib/plans/offer";
import { analysesWords, pictureLimitsOf } from "@/lib/plans/settings";
import { planSettings } from "@/lib/plans/store";

/*
 * Plans & pricing in the workspace (2026-12-01, the owner's design concept: "Choose your next step · Plans & pricing.
 * A listing analysis, a ZIP search, or a monthly allowance."): where this person stands, then the same free card and
 * three cards as the landing page (components/pricing/plan-cards.tsx, its words from lib/plans/offer.ts planOffer),
 * on the desk's light ground. Every price and count is the setting the server enforces; nothing is typed.
 *
 * Nothing is bought here: while buying is closed every card says "Opens soon" (the landing's rule), and when it is open
 * a card's way to buy leads to Plan & billing, where the checkout already is. Plan & billing stays the account's own
 * page: the card, the invoices, managing or cancelling a plan.
 */

export const metadata = { title: "Plans & pricing" };
export const dynamic = "force-dynamic";

const day = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A read that may fail leaves its part of the page out, not the page. */
async function read<T>(what: string, get: () => Promise<T>): Promise<T | null> {
  try {
    return await get();
  } catch (err) {
    console.error(`[plans] could not read ${what}`, err instanceof Error ? err.name : err);
    return null;
  }
}

/** One fact about where the person stands: a label, its value, a line under it. */
function Fact({ label, value, line, name }: { label: string; value: string; line?: string; name: string }) {
  return (
    <div className="min-w-0 rounded-[12px] border border-desk-line bg-desk px-4 py-3.5" data-plans-fact={name}>
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-500">{label}</p>
      <p className="mt-1.5 text-[17px] font-bold tracking-[-0.02em] text-ink-950" data-plans-value>
        {value}
      </p>
      {line && <p className="mt-1 text-xs leading-relaxed text-ink-500">{line}</p>}
    </div>
  );
}

export default async function PlansPage() {
  const { userId } = await auth();
  if (!userId) return null;
  const plans = await planSettings();
  const [plan, usage, buy] = await Promise.all([read("the plan", () => myPlan(userId)), read("the analyses", () => myUsage(userId)), buyingFor(userId, plans)]);
  // On sale to everyone only with a live Stripe key and the owner's Selling switch on: the landing page's rule.
  const onSale = buying({ mode: billingMode(), selling: plans.selling, admin: false }).public;
  const rentcast = rentcastFromEnv();
  const offer = planOffer(plans, {
    signedIn: true,
    onSale,
    realSales: rentcast !== null,
    pictures: picturesSetUp() ? pictureLimitsOf(plans) : null,
    lookups: rentcast ? lookupWords(rentcast.budget, plans.plan.lookups) : null,
  });

  const sub = plan?.sub ?? null;
  const first = usage?.first ?? null;
  const firstLeft = first ? Math.max(0, first.allowance - first.used) : 0;
  const credits = usage?.credits ?? 0;
  const n = plans.free.first;

  return (
    <div className="flex min-w-0 flex-col gap-10" data-plans-page>
      <header>
        <p className="eyebrow text-[11px] text-ink-500">Choose your next step</p>
        <h1 className="mt-3 text-[34px] font-bold leading-[1.05] tracking-[-0.055em] text-ink-950 sm:text-[46px]">
          Plans &amp; pricing<span className="text-orange">.</span>
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-700">A listing analysis, a ZIP search, or a monthly allowance.</p>
      </header>

      {/* Where this person stands: the same reads as Plan & billing (lib/billing/me.ts), in a few words. */}
      <section className="card p-5 sm:p-6" aria-labelledby="plans-you" data-plans-you={sub ? "plan" : plan?.admin ? "admin" : "none"}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="plans-you" className="text-[17px] font-bold tracking-tight text-ink-950">
            Where you stand
          </h2>
          <Link href="/app/billing" className="inline-flex items-center gap-1.5 text-sm font-semibold text-shell-900 underline-offset-2 hover:underline" data-plans-billing>
            Your plan, card and invoices: Plan &amp; billing
            <Icon name="arrow" className="h-4 w-4" />
          </Link>
        </div>
        {!plan && !usage ? (
          <p className="mt-3 text-sm text-ink-500">Your plan could not be read just now. Reload the page in a minute.</p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Fact
              name="plan"
              label="Your plan"
              value={sub ? "Monthly plan" : plan?.admin ? "Admin" : "No plan"}
              line={
                sub
                  ? sub.cancelAtPeriodEnd
                    ? `Cancelled: it runs until ${day(sub.periodEnd)}.`
                    : `Renews on ${day(sub.periodEnd)}.`
                  : plan?.admin
                    ? `You run this site: ${analysesWords(plan.usage.monthlyAnalyses)} a month.`
                    : "No card on file."
              }
            />
            {sub && usage ? (
              <Fact name="cycle" label="This billing cycle" value={`${usage.used} of ${usage.limit} used`} line="Full analyses; unused ones do not roll over." />
            ) : (
              <Fact
                name="first"
                label={first && first.allowance > 1 ? "Your free analyses" : "Your free analysis"}
                value={!first || first.allowance === 0 ? (n > 0 ? "Not on this account" : "None just now") : firstLeft > 0 ? (first.allowance > 1 ? `${firstLeft} of ${first.allowance} available` : "Available") : "Used"}
                line={first && first.allowance > 0 ? (firstLeft > 0 ? "Once per account. It counts only when a run gives a result." : "Its report stays in My deals.") : undefined}
              />
            )}
            <Fact name="credits" label="Single analyses" value={`${credits} left`} line={credits > 0 ? "Used one per full analysis, oldest first." : "Bought one at a time, when you need another."} />
          </div>
        )}
        {buy.allowed && !buy.public && (
          // Admins only: what they can buy (test mode, or a live key with Selling off) is bought where the checkout is.
          <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900" data-plans-admin-buy>
            {buy.test ? "TEST MODE: test purchases, only for admins, are on Plan & billing." : "Selling is off: only admins can buy, on Plan & billing."}
          </p>
        )}
      </section>

      {/* The design's pricing, as on the landing page: the same component and words, on the desk's light ground. */}
      <section aria-labelledby="plans-pricing" data-plans-pricing>
        <div className="mx-auto mb-9 max-w-2xl text-center">
          <p className="eyebrow text-[11px] text-ink-500">Straightforward pricing</p>
          <h2 id="plans-pricing" className="mt-4 text-[30px] font-bold leading-[1.08] tracking-[-0.05em] text-ink-950 sm:text-[40px]">
            {n > 0 ? (
              <>
                Start free.
                <span className="block">Choose what you need next.</span>
              </>
            ) : (
              <>
                Pay for what you analyze.
                <span className="block">Choose what you need.</span>
              </>
            )}
          </h2>
          <p className="mt-4 leading-relaxed text-ink-700" data-plans-lede>
            {n > 0 ? `Try ${n === 1 ? "one listing analysis" : `${n} listing analyses`} free. Then pay per analysis, search an area, or choose a monthly plan.` : "Pay per analysis, search an area, or choose a monthly plan."}
          </p>
        </div>
        {/* No "Explore a sample" here, unlike the concept: the workspace shows the person's own houses, never a sample. */}
        <PlanCards offer={offer} tone="light" />
      </section>
    </div>
  );
}
