import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { BuyButton, PortalButton } from "@/components/billing/buy-button";
import { PlanCards } from "@/components/billing/plan-cards";
import { BLOCKED_WORDS } from "@/lib/billing/checkout";
import { buyingFor, billingMode, myPlan, myUsage } from "@/lib/billing/me";
import { prismaBillingStore } from "@/lib/billing/prisma-store";
import { revoked } from "@/lib/billing/rules";
import { rentcastFromEnv } from "@/lib/data/house-data";
import type { Purchase } from "@/lib/billing/store";
import { pictureMonth, picturesSetUp } from "@/lib/pictures/setup";
import { REPORT_CREDIT_MONTHS, analysesWords, firstWords, money } from "@/lib/plans/settings";
import { analysesLeft } from "@/lib/usage/limits";
import { planSettings } from "@/lib/plans/store";
import { CREDIT_REFUND_DAYS, LEGAL } from "@/lib/legal";
import { ContactLine } from "@/components/legal/legal-page";
import { ZIP_PASS_DAYS, planZipsUsed } from "@/lib/billing/zip-pass";

export const metadata = { title: "Plan & billing" };
export const dynamic = "force-dynamic";

const day = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

function Meter({ label, used, limit, name }: { label: string; used: number; limit: number; name: string }) {
  const share = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="min-w-0" data-meter={name}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-ink-900">{label}</span>
        <span className="tabular text-ink-700" data-meter-count>
          {used} of {limit} used
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink-100" role="img" aria-label={`${used} of ${limit} used`}>
        <div className={`h-full rounded-full ${used >= limit ? "bg-thin" : "bg-ink-950"}`} style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

/** A read that may fail leaves its part of the page out, not the page. */
async function read<T>(what: string, get: () => Promise<T>): Promise<T | null> {
  try {
    return await get();
  } catch (err) {
    console.error(`[billing] could not read ${what}`, err instanceof Error ? err.name : err);
    return null;
  }
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, params] = await Promise.all([auth(), searchParams]);
  if (!userId) return null;
  const now = new Date();
  const settings = await planSettings();
  const mode = billingMode();
  const [plan, usage, buy, allPurchases, customer, pictureUse, zipPasses] = await Promise.all([
    myPlan(userId),
    read("the month", () => myUsage(userId)),
    buyingFor(userId, settings),
    mode ? read("the purchases", () => prismaBillingStore.purchasesOf(userId, mode)) : Promise.resolve<Purchase[] | null>([]),
    mode ? read("the customer", () => prismaBillingStore.customerOf(userId, mode)) : Promise.resolve(null),
    picturesSetUp() ? read("the pictures", () => pictureMonth(userId)) : Promise.resolve(null),
    // The ZIP codes opened to them in Find deals (lib/billing/zip-pass.ts): the free one, and the ones bought in this mode.
    read("the ZIP codes", () => prismaBillingStore.zipPassesOf(userId)),
  ]);
  // Single listing analyses and ZIP codes are different purchases: each has its own list.
  const purchases = allPurchases ? allPurchases.filter((p) => p.kind === "report") : allPurchases;
  const zips = (zipPasses ?? []).filter((p) => p.mode === "free" || p.mode === mode).sort((a, b) => b.until.getTime() - a.until.getTime());
  const zipPaid = new Map((allPurchases ?? []).filter((p) => p.kind === "zip").map((p) => [p.id, p]));
  // On the monthly plan: the ZIP codes it includes this billing cycle, and how many are opened (lib/billing/zip-pass.ts).
  const planZips = plan.sub && mode && plan.usage.period && settings.plan.zips > 0 ? { of: settings.plan.zips, used: planZipsUsed(zipPasses ?? [], plan.usage.period.start, mode) } : null;
  const sub = plan.sub;
  const credits = usage?.credits ?? 0;
  const open = (purchases ?? []).filter((p) => p.status === "paid" && p.used < p.credits && p.expiresAt > now);
  const sale = !buy.allowed ? "soon" : buy.test ? "test" : "open";
  const month = sub ? "this billing cycle" : "this month";
  // Someone with no plan (2026-12-01): the free first analyses, once per account, instead of a month.
  const first = usage?.first ?? null;
  const firstLeft = first ? Math.max(0, first.allowance - first.used) : 0;
  // Find deals exists where real sold prices are connected (its houses may have no photos: see below).
  const finder = rentcastFromEnv() !== null;

  return (
    <div className="flex min-w-0 flex-col gap-7" data-billing>
      <div>
        <p className="eyebrow mb-2.5">Your account</p>
        <h1 className="page-title">Plan &amp; billing</h1>
        <p className="page-lede max-w-2xl">What you are on, what is used, and how to get more. Payments are taken by Stripe: RenoFlip never sees or stores your card.</p>
        {/* What each way of analyzing costs is on Plans & pricing (2026-12-01, the design's page). */}
        <Link href="/app/plans" className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-shell-900 underline-offset-2 hover:underline" data-billing-plans>
          See plans &amp; pricing
          <span aria-hidden>→</span>
        </Link>
      </div>

      {params.canceled && (
        <p className="rounded-xl border border-ink-200 bg-white p-3 text-sm text-ink-700" data-billing-canceled>
          The payment was not finished, and nothing was charged.
        </p>
      )}

      <section className="card grid grid-cols-1 gap-7 p-5 sm:p-7 lg:grid-cols-[1fr_1.2fr]" data-billing-plan={plan.plan}>
        <div className="min-w-0">
          <p className="kicker text-ink-500">Your plan</p>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-ink-950" data-plan-name>
            {sub ? "Monthly plan" : plan.admin ? "Admin" : "No plan"}
          </h2>
          {sub ? (
            <p className="mt-2 text-sm leading-relaxed text-ink-700" data-plan-terms>
              {/* The plan's own number (an admin's allowance, which can be larger, is said below). */}
              {sub.priceCents !== null ? `${money(sub.priceCents)} a month, ${analysesWords(settings.plan.analyses)} each billing cycle, no rollover. ` : ""}
              {sub.cancelAtPeriodEnd ? `Cancelled: it runs until ${day(sub.periodEnd)} and is not billed again.` : `Renews on ${day(sub.periodEnd)}.`}
            </p>
          ) : plan.admin ? (
            <p className="mt-2 text-sm leading-relaxed text-ink-700">You run this site: {analysesWords(plan.usage.monthlyAnalyses)} a month, counted from the 1st. No card on file.</p>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-ink-700" data-plan-first>
              No card on file. {firstWords(settings.free.first)}, once per account{settings.free.first > 0 ? (firstLeft > 0 ? ": yours is waiting." : ": yours is used, and its report is yours to reopen.") : "."}
            </p>
          )}
          {sub?.status === "past_due" && (
            <p className="mt-3 rounded-lg border border-thin-line bg-thin-soft px-3 py-2 text-xs text-thin" data-plan-past-due>
              Your last payment did not go through. Stripe will try again; update your card under Manage billing so the plan does not end.
            </p>
          )}
          {sub && plan.usage.renewing && (
            <p className="mt-3 rounded-lg border border-ink-200 bg-[#f6f7f3] px-3 py-2 text-xs text-ink-700" data-plan-renewing>
              Stripe is taking the payment for your new billing cycle. Its analyses and pictures open as soon as it is paid; until then you have what was left of the cycle before.
            </p>
          )}
          {!sub && plan.blocked && (
            <p className="mt-3 rounded-lg border border-thin-line bg-thin-soft px-3 py-2 text-xs text-thin" data-plan-open-at-stripe={plan.blocked.why}>
              {BLOCKED_WORDS[plan.blocked.why]}
            </p>
          )}
          {plan.admin && sub && (
            <p className="mt-3 text-xs text-ink-500" data-plan-admin>
              You run this site, so your own allowance is never less than an admin&apos;s ({plan.usage.monthlyAnalyses} analyses), whatever you buy here.
            </p>
          )}
          {customer && (
            <div className="mt-5">
              <PortalButton label="Manage billing" />
              <p className="mt-2 text-xs text-ink-500">Card, invoices and cancelling, on Stripe&apos;s own page.</p>
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {!usage ? (
            <p className="text-sm text-ink-500">Your analyses could not be read just now. Reload the page in a minute.</p>
          ) : first ? (
            <div data-billing-first={firstLeft > 0 ? "available" : "used"}>
              <p className="text-sm font-semibold text-ink-900">
                Your free analysis: <span data-first-state>{firstLeft > 0 ? (first.allowance > 1 ? `${firstLeft} of ${first.allowance} available` : "available") : "used"}</span>
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">Once per account. It counts only when a run gives a result: a run that fails gives it back.</p>
            </div>
          ) : (
            <Meter name="analyses" label={`Full analyses ${month}`} used={usage.used} limit={usage.limit} />
          )}
          {pictureUse && !pictureUse.unread && (
            <>
              <Meter name="pictures" label={`Renovation pictures ${month}`} used={pictureUse.picture.used} limit={pictureUse.picture.limit} />
              <Meter name="staging" label={`Staged pictures ${month}`} used={pictureUse.stage.used} limit={pictureUse.stage.limit} />
            </>
          )}
          {usage && (
            <p className="text-xs text-ink-500" data-billing-resets>
              {first ? (pictureUse && !pictureUse.unread ? `The picture counts start again on ${day(usage.resetsOn)}. ` : "") : `${sub ? "Your plan's" : "Your"} counts start again on ${day(usage.resetsOn)}. `}
              Quick numbers, deal searches, reopening a saved report and changing it in Deal Studio never count.
            </p>
          )}
          <div className="rounded-lg bg-[#f6f7f3] px-4 py-3" data-billing-credits>
            <p className="text-sm font-semibold text-ink-900">
              Single analyses bought: <span className="tabular" data-credits-left>{credits}</span> left
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">
              {open.length
                ? `Used one per full analysis${sub ? " after your billing cycle's own are spent" : ""}${first ? " after your free one" : ""}, oldest first. The next to run out is good until ${day(open[0].expiresAt)}.`
                : `A single listing analysis bought here gives ${settings.report.analyses === 1 ? "one full analysis" : analysesWords(settings.report.analyses)}, used ${sub ? "after your billing cycle's own are spent" : "when you run one"}, good for ${REPORT_CREDIT_MONTHS} months.`}
            </p>
          </div>
        </div>
      </section>

      <section className="flex min-w-0 flex-col gap-4" data-billing-buy={sale}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-ink-900" data-choose-how>{usage && analysesLeft(usage) === 0 ? "Choose how to continue" : sale !== "soon" ? "Get more" : sub ? "Buying more" : "What comes after your free analysis"}</h2>
          {sale === "soon" && <p className="text-sm text-ink-500">{sub ? "Nothing more can be bought right now. Your plan runs as it is." : "Buying is not open yet: nothing here can be bought, and no card is asked for."}</p>}
          {sale === "open" && !buy.public && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900" data-admin-only-banner>
              Selling is off: only admins see these buttons. A LIVE key is connected, so what you pay here is real money.
            </p>
          )}
          {sale === "test" && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900" data-test-banner>
              TEST MODE: no real money. Only admins see these buttons. Stripe&apos;s test card is 4242 4242 4242 4242, any future date, any code.
            </p>
          )}
        </div>
        <PlanCards
          settings={settings}
          pictures={picturesSetUp()}
          finder={rentcastFromEnv() !== null}
          sale={sale}
          hasPlan={Boolean(sub)}
          report={<BuyButton kind="report" label={`Buy a single analysis for ${money(settings.report.priceCents)}`} />}
          plan={
            sub ? (
              <p className="text-sm text-ink-700">You are on it{revoked(sub) ? "" : `, until ${day(sub.periodEnd)}`}.</p>
            ) : plan.blocked ? (
              // An earlier plan of theirs is still open at Stripe: settled first under Manage billing, or a second checkout could bill twice.
              <p className="text-sm text-ink-700" data-plan-blocked={plan.blocked.why}>
                {BLOCKED_WORDS[plan.blocked.why]}
              </p>
            ) : (
              <BuyButton kind="plan" label={`Start the plan for ${money(settings.plan.priceCents)} a month`} accent />
            )
          }
        />
        {sale !== "soon" && (
          <p className="max-w-3xl text-xs leading-relaxed text-ink-500" data-billing-honest>
            What you buy is more of the same analysis your free one gives. Its resale estimate has not been measured against completed flips yet: check the comparable sales before you offer. A single analysis or one of the plan&apos;s is used only when a run gives a result{finder ? " (a house from Find deals with no photos, worked from your repair choice, included)" : ""}; a run that fails or ends without one gives it back, so trying again is never a second charge. Reopening a saved report and changing it in Deal Studio never use one. The plan&apos;s analyses do not roll over. RenoFlip also has one daily limit for everyone together: on a very busy day analyses pause until the next day (UTC), paid ones included.
          </p>
        )}
        {/* What a purchase agrees to (lib/legal.ts): the pages exist, so a buyer can read them before paying. */}
        <p className="max-w-3xl text-xs leading-relaxed text-ink-500" data-billing-legal>
          Buying follows RenoFlip&apos;s{" "}
          <Link href={LEGAL.terms} className="font-semibold text-ink-700 underline underline-offset-2">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href={LEGAL.refunds} className="font-semibold text-ink-700 underline underline-offset-2">
            Refund Policy
          </Link>
          : cancel the monthly plan any time and it runs to the end of the paid billing cycle; an unused single listing analysis is refunded if you ask within {CREDIT_REFUND_DAYS} days; billing mistakes are always refunded. The{" "}
          <Link href={LEGAL.privacy} className="font-semibold text-ink-700 underline underline-offset-2">
            Privacy Policy
          </Link>{" "}
          says what is kept about you.
        </p>
        {/* Where to write about money (lib/legal.ts legalContact): the address shown, and a mailto link. */}
        <ContactLine className="text-xs text-ink-700" label="Questions about a charge or a refund" />
      </section>

      {(zips.length > 0 || planZips) && (
        <section className="card p-5 sm:p-7" data-billing-zips>
          <h2 className="text-[15px] font-bold tracking-tight text-ink-900">Your ZIP codes in Find deals</h2>
          {planZips && (
            <p className="mt-1 text-sm text-ink-900" data-plan-zips>
              Your monthly plan includes {planZips.of} ZIP codes each billing cycle: <span className="tabular font-semibold">{Math.min(planZips.used, planZips.of)}</span> opened, {Math.max(0, planZips.of - planZips.used)} left.
            </p>
          )}
          <p className="mt-1 text-xs text-ink-500">
            A ZIP code is open for {ZIP_PASS_DAYS} days: search it as often as you like{settings.zip.checks > 0 ? `, and check up to ${settings.zip.checks} of its homes closer` : ""}. {money(settings.zip.priceCents)} each after your free one{planZips ? " and the ones your plan includes" : ""}; paid in{" "}
            <Link href="/app/find" className="font-semibold text-ink-900 underline underline-offset-2">
              Find deals
            </Link>
            .
          </p>
          <ul className="mt-3 divide-y divide-ink-100 text-sm">
            {zips.map((z) => {
              const paid = z.purchaseId ? zipPaid.get(z.purchaseId) : null;
              const state = z.endedAt ? (paid?.status === "disputed" ? "Disputed: closed" : "Refunded: closed") : z.until <= now ? `Ran out on ${day(z.until)}` : z.startsAt > now ? `Opens ${day(z.startsAt)}, until ${day(z.until)}` : `Open until ${day(z.until)}`;
              return (
                <li key={z.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5" data-zip-pass={z.endedAt ? "closed" : z.until <= now ? "over" : "open"}>
                  <span className="text-ink-900">
                    <strong className="font-semibold">{z.zip}</strong> · {z.source === "free" ? "your free ZIP code" : z.source === "plan" ? "included in your plan" : `bought ${day(paid?.createdAt ?? z.startsAt)}`}
                  </span>
                  <span className="text-ink-500" data-zip-searched={z.searchedAt ? "yes" : "no"}>
                    {state}
                    {z.endedAt ? "" : z.searchedAt ? ` · searched ${day(z.searchedAt)}` : z.failedAt ? ` · its search failed on ${day(z.failedAt)}` : " · not searched yet"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(purchases ?? []).length > 0 && (
        <section className="card p-5 sm:p-7" data-billing-purchases>
          <h2 className="text-[15px] font-bold tracking-tight text-ink-900">Single analyses you bought</h2>
          <ul className="mt-3 divide-y divide-ink-100 text-sm">
            {(purchases ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5" data-purchase={p.status}>
                <span className="text-ink-900">
                  {day(p.createdAt)} · {money(p.amountCents)}
                </span>
                <span className="text-ink-500">
                  {p.status === "refunded" ? "Refunded: its unused analysis was taken back" : p.status === "disputed" ? "Disputed: its unused analysis was taken back" : p.expiresAt <= now && p.used < p.credits ? `Ran out on ${day(p.expiresAt)}` : `${p.used} of ${p.credits} used · good until ${day(p.expiresAt)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-ink-500">
        <Link href="/app/analyze" className="font-semibold text-ink-900 underline underline-offset-2">
          Back to analyzing
        </Link>
      </p>
    </div>
  );
}
