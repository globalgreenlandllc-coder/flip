import Link from "next/link";
import { notFound } from "next/navigation";
import { CONTACT_EMAIL, LEGAL, legalContact } from "@/lib/legal";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { CheckButton, ClearDisputeButton, SellingSwitch } from "@/components/admin/payments-controls";
import { adminUser } from "@/lib/admin/me";
import { billingFigures, prismaBillingStore, recentZipPasses } from "@/lib/billing/prisma-store";
import { refundOwed } from "@/lib/billing/zip-pass";
import { webhookAddress } from "@/lib/billing/rules";
import { squareConfig } from "@/lib/billing/square";
import { keyProblem, stripeConfig } from "@/lib/billing/stripe";
import type { Task } from "@/lib/billing/store";
import { MAX_ATTEMPTS } from "@/lib/billing/tasks";
import { HANDLED_EVENTS } from "@/lib/billing/webhook";
import { effectWords } from "@/lib/plans/settings";
import { planSettings } from "@/lib/plans/store";
import { checkSquareAction, checkStripeAction, clearDisputeAction, retryTasksAction, setSellingAction } from "./actions";

export const metadata = { title: "Admin · Payments" };
export const dynamic = "force-dynamic";

function Row({ label, value, tone = "plain", name }: { label: string; value: string; tone?: "plain" | "good" | "bad" | "thin"; name: string }) {
  const colour = tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : tone === "thin" ? "text-thin" : "text-ink-900";
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2.5" data-pay-row={name}>
      <dt className="text-sm text-ink-500">{label}</dt>
      <dd className={`text-sm font-semibold ${colour}`}>{value}</dd>
    </div>
  );
}

const taskWords = (t: Task) => (t.kind === "cancel_duplicate" ? "Cancel a second plan, then refund its first payment" : "Stop a refunded or disputed plan");
const disputeWords = { report: "a single listing analysis", zip: "a ZIP-code search", plan: "the monthly plan", payment: "a payment not recorded yet" } as const;

/** "in 5 minutes", "in 2 hours", "now": when something comes. */
const until = (at: Date, now: Date) => {
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000);
  if (minutes < 1) return "with the next event";
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}, with the next event after that`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} hour${hours === 1 ? "" : "s"}, with the next event after that`;
};

const ago = (at: Date, now: Date) => {
  const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.round(hours / 24)} days ago`;
};

/**
 * Payments, for the people who run the site (the owner's ask of 2026-11-30): is Stripe connected and in which mode,
 * does it answer, did its events arrive, what is sold; the same for Square, through which nothing is sold yet; and the
 * one switch that puts the plans on sale. No key or token is ever shown here: they live in the project's settings.
 */
export default async function PaymentsAdminPage() {
  if (!(await adminUser())) notFound();
  const now = new Date();
  const settings = await planSettings({ fresh: true });
  const stripe = stripeConfig();
  const badKey = keyProblem();
  const attention = stripe ? await prismaBillingStore.attention(stripe.mode, now).catch(() => null) : null;
  const square = squareConfig();
  // The ZIP codes opened lately, with whether each was searched (what a refund of one asks).
  const zipPasses = stripe ? await recentZipPasses(stripe.mode).catch(() => []) : [];
  const figures = stripe
    ? await billingFigures(stripe.mode, now).catch((err: unknown) => {
        console.error("[admin] the payment figures could not be read", err instanceof Error ? err.name : err);
        return null;
      })
    : null;
  // Where Stripe is to send its events: on FLIP_SITE_ORIGIN only, and shown only once it is set (the re-check of
  // 2026-11-30). Stripe does not follow a redirect, so it must be the address people end on; any guess without the
  // setting (Vercel's production name, the request's own host) may be the bare domain that redirects.
  const webhook = webhookAddress();
  const siteSet = Boolean(process.env.FLIP_SITE_ORIGIN?.trim());
  // The policy pages' contact address (lib/legal.ts): RenoFlip's info@renoflip.app, or FLIP_CONTACT_EMAIL's in its place.
  const contact = legalContact();
  const contactOverride = contact !== CONTACT_EMAIL;
  const who = !stripe
    ? "Nothing can be bought: no Stripe key is connected."
    : stripe.mode === "test"
      ? "A TEST key is connected: only admins see buy buttons, marked test mode, and no real money moves, whatever this switch says."
      : settings.selling
        ? "A LIVE key is connected and selling is on: everyone sees the buy buttons and pays real money."
        : "A LIVE key is connected and selling is off: only admins see buy buttons, and what they pay is real money.";

  return (
    <div className="flex min-w-0 flex-col gap-7" data-admin-payments>
      <AdminSwitch on="payments" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Payments</p>
        <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.055em] text-ink-950 sm:text-[52px]">
          Who takes the money.
          <br />
          <span className="text-[#7d878c]">Is it connected.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-500">Stripe takes payments for RenoFlip. Square is checked here too, and nothing is sold through it yet. The keys themselves are kept in the project&apos;s settings on Vercel and are never shown on this page.</p>
      </div>

      <section className="card flex flex-col gap-4 p-5 sm:p-7" data-selling-card>
        <h2 className="text-[17px] font-bold tracking-tight text-ink-900">Selling</h2>
        <p className="max-w-3xl text-sm leading-relaxed text-ink-700" data-selling-who>
          {who}
        </p>
        <p className="max-w-3xl text-sm leading-relaxed text-ink-700" data-policies={contactOverride ? "contact-override" : "contact-built-in"}>
          The policy pages are published:{" "}
          <Link href={LEGAL.terms} className="font-semibold underline underline-offset-2">
            Terms of Service
          </Link>
          ,{" "}
          <Link href={LEGAL.privacy} className="font-semibold underline underline-offset-2">
            Privacy Policy
          </Link>{" "}
          and{" "}
          <Link href={LEGAL.refunds} className="font-semibold underline underline-offset-2">
            Refund Policy
          </Link>
          .{" "}
          <span data-policies-contact>
            Contact address on the policy pages: <strong>{contact}</strong>
            {contactOverride ? " (from FLIP_CONTACT_EMAIL)" : ""}.
          </span>
        </p>
        <SellingSwitch on={settings.selling} set={setSellingAction} turnOn={`${effectWords("selling", false, true)} Before you do, with a live key: have a lawyer read the policy pages, and the landing page must still say the resale estimate has not been measured against completed flips.`} turnOff={effectWords("selling", true, false)} />
      </section>

      {attention && (attention.disputed.length > 0 || attention.cleared.length > 0 || attention.duplicates.length > 0 || attention.failing.length > 0 || attention.gaveUp.length > 0 || attention.otherMode.length > 0 || attention.strayReversals.length > 0) && (
        <section className="card flex flex-col gap-4 border-thin-line p-5 sm:p-7" data-attention>
          <h2 className="text-[17px] font-bold tracking-tight text-ink-900">Needs your attention</h2>
          {attention.disputed.length > 0 && (
            <div data-attention-disputed>
              <p className="text-sm font-semibold text-ink-900">Disputed payments: buying is paused for these people until you clear it</p>
              <p className="mt-0.5 text-xs text-ink-500">Settle it with the person and their bank first. Clearing lets them buy again; the dispute stays on record.</p>
              <ul className="mt-2 flex flex-col gap-2 text-sm text-ink-700">
                {[...new Set(attention.disputed.map((d) => d.userId))].map((userId) => (
                  <li key={userId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1" data-dispute-person={userId}>
                    <span>
                      {userId}:{" "}
                      {attention.disputed
                        .filter((d) => d.userId === userId)
                        .map((d) => `${disputeWords[d.what]}, ${d.at.toISOString().slice(0, 10)}`)
                        .join("; ")}
                    </span>
                    <ClearDisputeButton userId={userId} clear={clearDisputeAction} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {attention.cleared.length > 0 && (
            <details className="text-sm text-ink-700" data-attention-cleared>
              <summary className="cursor-pointer font-semibold text-ink-900">Disputes cleared ({attention.cleared.length})</summary>
              <ul className="mt-1 list-disc pl-5">
                {attention.cleared.map((d) => (
                  <li key={d.id}>
                    {d.userId}: {disputeWords[d.what]}, {d.at.toISOString().slice(0, 10)} · cleared {d.clearedAt?.toISOString().slice(0, 10)} by {d.clearedBy ?? "an admin"}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {attention.duplicates.length > 0 && (
            <div data-attention-duplicates>
              <p className="text-sm font-semibold text-ink-900">A second plan of the same person (the newer of two): cancelled and its first payment refunded</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink-700">
                {attention.duplicates.map((d) => (
                  <li key={d.stripeSubscriptionId}>
                    {d.userId}: {d.stripeSubscriptionId} (the plan they keep: {d.duplicateOf}) · {d.done ? "cancelled and refunded" : d.lastError ? `not done yet: ${d.lastError}` : "being done"}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {attention.gaveUp.length > 0 && (
            <div data-attention-gave-up>
              <p className="text-sm font-semibold text-bad">Given up on after {MAX_ATTEMPTS} tries: do these by hand in Stripe, or press Try again now once the reason is fixed</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink-700">
                {attention.gaveUp.map((t) => (
                  <li key={t.id}>
                    {t.mode === "live" ? "LIVE" : "TEST"} · {taskWords(t)} {t.stripeSubscriptionId} · {t.attempts} tries · {t.lastError ?? "no reason given"}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {attention.failing.length > 0 && (
            <div data-attention-failing>
              <p className="text-sm font-semibold text-ink-900">Things to do at Stripe that failed: tried again after Stripe&apos;s next events, waiting longer each time ({MAX_ATTEMPTS} tries at most)</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink-700">
                {attention.failing.map((t) => (
                  <li key={t.id}>
                    {taskWords(t)} {t.stripeSubscriptionId} · {t.attempts} tries · {t.lastError ?? "no reason given"}
                    {t.nextTryAt ? ` · next try ${until(t.nextTryAt, now)}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {attention.otherMode.length > 0 && (
            <div data-attention-other-mode>
              <p className="text-sm font-semibold text-ink-900">Waiting for a {stripe?.mode === "live" ? "TEST" : "LIVE"} key: written while that key was connected, they can be done only with it (they never hold up this key&apos;s)</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink-700">
                {attention.otherMode.map((t) => (
                  <li key={t.id}>
                    {taskWords(t)} {t.stripeSubscriptionId} · {t.attempts} tries{t.lastError ? ` · ${t.lastError}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {attention.strayReversals.length > 0 && (
            <div data-attention-reversals>
              <p className="text-sm font-semibold text-ink-900">A refund or dispute of a payment RenoFlip has not recorded (an hour on): look it up in Stripe</p>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink-700">
                {attention.strayReversals.map((t) => (
                  <li key={t.id}>
                    {t.userId}: {t.paymentIntent} ({t.reason})
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* Always here while the box is: its own answer must outlive the list it empties. */}
          <CheckButton name="tasks" check={retryTasksAction} label="Try again now" />
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7" data-pay-card="stripe">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[17px] font-bold tracking-tight text-ink-900">Stripe</h2>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${!stripe ? "bg-ink-100 text-ink-700" : stripe.mode === "live" ? "bg-good-soft text-good" : "bg-amber-50 text-amber-900"}`} data-stripe-mode>
              {!stripe ? "Not connected" : stripe.standIn ? "STAND-IN (not Stripe)" : stripe.mode === "live" ? "LIVE mode" : "TEST mode"}
            </span>
          </div>
          {stripe?.standIn && (
            <p className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm font-semibold text-bad" data-stand-in>
              STRIPE_API_BASE points at a stand-in on this machine ({stripe.standIn.host}:{stripe.standIn.port}). This is a test set-up, not Stripe.
            </p>
          )}
          {stripe?.baseIgnored && (
            <p className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm font-semibold text-bad" data-base-ignored>
              STRIPE_API_BASE is set on the project and was IGNORED: it is honoured only with a test key and an address on the server itself. Remove it from the project&apos;s settings.
            </p>
          )}
          <dl className="divide-y divide-ink-100">
            <Row name="key" label="Secret key (STRIPE_SECRET_KEY)" value={stripe ? `Set, a ${stripe.mode} key` : (badKey ?? "Not set")} tone={stripe ? "good" : badKey ? "bad" : "plain"} />
            <Row name="webhook" label="Webhook signing secret (STRIPE_WEBHOOK_SECRET)" value={stripe?.webhookSecret ? "Set" : "Not set"} tone={stripe?.webhookSecret ? "good" : stripe ? "bad" : "plain"} />
            <Row name="last-event" label="Last event from Stripe" value={!stripe ? "—" : figures === null ? "Could not be read" : figures.lastEvent ? `${figures.lastEvent.type}, ${ago(figures.lastEvent.at, now)} (${figures.lastEvent.outcome})` : "None yet"} tone={stripe && figures && !figures.lastEvent ? "thin" : "plain"} />
            <Row name="subscribers" label="On the monthly plan now" value={figures ? String(figures.subscribers) : "—"} />
            <Row name="reports" label="Reports sold" value={figures ? `${figures.reportsSold} in all · ${figures.reportsThisMonth} this month` : "—"} />
            <Row name="zips" label="ZIP codes sold (Find deals)" value={figures ? `${figures.zipsSold} in all · ${figures.zipsThisMonth} this month · ${figures.freeZips} free ones used` : "—"} />
          </dl>
          {zipPasses.length > 0 && (
            <details className="rounded-lg bg-[#f6f7f3] px-4 py-3 text-sm text-ink-700" data-admin-zips>
              <summary className="cursor-pointer font-semibold text-ink-900">ZIP codes opened lately ({zipPasses.length})</summary>
              <p className="mt-2 text-xs text-ink-500">
                By the Refund Policy: a search that worked is paid for, even with no deals found; a paid ZIP code whose search failed and never worked is refunded (marked &quot;refund owed&quot; here). A full refund in
                Stripe closes its ZIP codes here by itself; a part refund changes nothing here.
              </p>
              <ul className="mt-2 divide-y divide-ink-100 text-xs">
                {zipPasses.map((z) => (
                  <li key={z.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1.5" data-admin-zip={z.searchedAt ? "searched" : refundOwed(z) ? "refund-owed" : "unsearched"}>
                    <span className="text-ink-900">
                      <strong className="font-semibold">{z.zip}</strong> · {z.source === "free" ? "free" : z.source === "plan" ? "included in a plan" : "bought"} · {z.userId}
                    </span>
                    <span>
                      {z.endedAt ? `closed ${z.endedAt.toISOString().slice(0, 10)}` : `${z.startsAt.toISOString().slice(0, 10)} to ${z.until.toISOString().slice(0, 10)}`} · {z.searchedAt ? `searched ${z.searchedAt.toISOString().slice(0, 10)}` : z.failedAt ? `search failed ${z.failedAt.toISOString().slice(0, 10)}${refundOwed(z) ? ": refund owed" : ""}` : "not searched"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <CheckButton name="stripe" check={checkStripeAction} />
          <details className="rounded-lg bg-[#f6f7f3] px-4 py-3 text-sm text-ink-700" data-steps="stripe">
            <summary className="cursor-pointer font-semibold text-ink-900">How to connect Stripe (test mode first)</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed">
              <li>
                In Vercel, project → Settings → Environment Variables, add <code>FLIP_SITE_ORIGIN</code> with the value <code>https://www.renoflip.app</code> (the address people use), Production only.{siteSet ? " (It is set.)" : " (Not set yet.)"}
              </li>
              <li>Sign in at dashboard.stripe.com. Use an account for RenoFlip alone, or make a new one under your login (the account menu, top left, then New account): a Stripe account shared with another product sends that product&apos;s events here too (they are ignored, but it is cleaner apart).</li>
              <li>Switch the dashboard to <b>Test mode</b> (a sandbox). Open Developers → API keys and copy the standard <b>Secret key</b> (it starts with sk_test_). A restricted key (rk_) is not accepted.</li>
              <li>In Vercel, open the project → Settings → Environment Variables → Add: name <code>STRIPE_SECRET_KEY</code>, the key as its value, for <b>Production</b> only.</li>
              <li>
                Back in Stripe: Developers → Webhooks → Add endpoint.{" "}
                {webhook ? (
                  <>
                    The endpoint URL is <code className="break-all" data-webhook-url>{webhook}</code>. It must be exactly this address: it must not redirect (Stripe does not follow a redirect, so renoflip.app without www would not do).
                  </>
                ) : (
                  <b className="text-bad" data-webhook-url-missing>
                    The endpoint URL is shown here once FLIP_SITE_ORIGIN is set (step 1) and the site redeployed: it must be the exact address people end on, and any guess without it may be one that redirects.
                  </b>
                )}{" "}
                Tick these events:
                <span className="mt-1 block break-words font-mono text-xs" data-webhook-events>{HANDLED_EVENTS.join(", ")}</span>
              </li>
              <li>Open the endpoint you just made and reveal its <b>Signing secret</b> (it starts with whsec_). In Vercel add <code>STRIPE_WEBHOOK_SECRET</code> with that value, Production only.</li>
              <li>In Vercel press Redeploy. Then come back here and press Check connection.</li>
              <li>In Stripe, open the endpoint and press <b>Send test event</b>: it must answer <b>200</b>. Anything else (a 3xx is a redirect, a 4xx a wrong secret) means the address or the secret is not right.</li>
              <li>In Stripe, Settings → Billing → Subscriptions and emails → <b>Manage failed payments</b>: when all retries for a payment fail, choose <b>cancel the subscription</b>. Until then a plan whose renewal failed keeps only what was left of the month paid for, for three days.</li>
              <li>Try it: open Plan &amp; billing, buy a single analysis with the test card 4242 4242 4242 4242 (any future date, any code). &quot;Last event from Stripe&quot; here should change within seconds.</li>
              <li>Nothing to set for &quot;Manage billing&quot;: RenoFlip makes its own billing portal settings at Stripe (cancel at the end of the month, the card, invoices; no plan switching or pausing).</li>
            </ol>
          </details>
          <details className="rounded-lg bg-[#f6f7f3] px-4 py-3 text-sm text-ink-700" data-steps="live">
            <summary className="cursor-pointer font-semibold text-ink-900">How to go live later</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed">
              <li>Finish Stripe&apos;s own account set-up (business details, bank account) until Check connection says charges are enabled.</li>
              <li>
                The Terms, Privacy and Refund pages are published (/terms, /privacy, /refunds), with {contact} as the address to write to. Optionally add <code>FLIP_LEGAL_NAME</code> in
                Vercel with your company&apos;s legal name once you have one. Have a lawyer read the pages before you sell for real. Decide about sales tax (Stripe Tax is not switched on by
                RenoFlip).
              </li>
              <li>In Stripe, leave Test mode. Copy the live Secret key (sk_live_), add a webhook endpoint with the same URL and events in live mode, and copy its signing secret.</li>
              <li>In Vercel, replace the values of <code>STRIPE_SECRET_KEY</code> and <code>STRIPE_WEBHOOK_SECRET</code> with the live ones, both together (a live key with a test secret, or the other way round, takes payments that are never recorded), and Redeploy. Press Send test event on the live endpoint: 200.</li>
              <li>In Clerk, turn off self-service account deletion: deleting an account does not cancel its plan at Stripe.</li>
              <li>Buy one single analysis yourself with a real card and refund it in Stripe: it should appear under Single analyses bought, then be taken back.</li>
              <li>Raise the daily limit for everyone together (Admin → Plans &amp; limits) to what paying customers will need: it stops paid analyses too.</li>
              <li>Switch Selling on, above. Test-mode purchases do not carry over to live mode.</li>
            </ol>
          </details>
        </section>

        <section className="card flex min-w-0 flex-col gap-4 p-5 sm:p-7" data-pay-card="square">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[17px] font-bold tracking-tight text-ink-900">Square</h2>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${square ? "bg-amber-50 text-amber-900" : "bg-ink-100 text-ink-700"}`} data-square-mode>
              {!square ? "Not connected" : square.standIn ? "STAND-IN (not Square)" : square.environment === "sandbox" ? "Sandbox" : "Production"}
            </span>
          </div>
          <p className="rounded-lg border border-ink-200 bg-[#f6f7f3] px-3 py-2 text-sm font-semibold text-ink-900" data-square-not-built>
            Taking payments through Square is not built yet. Stripe takes payments today.
          </p>
          {square?.baseIgnored && (
            <p className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm font-semibold text-bad">SQUARE_API_BASE is set on the project and was IGNORED. Remove it from the project&apos;s settings.</p>
          )}
          <dl className="divide-y divide-ink-100">
            <Row name="square-token" label="Access token (SQUARE_ACCESS_TOKEN)" value={square ? "Set" : "Not set"} tone={square ? "good" : "plain"} />
            <Row name="square-env" label="Environment (SQUARE_ENVIRONMENT)" value={square ? square.environment : "—"} />
          </dl>
          <CheckButton name="square" check={checkSquareAction} />
          <details className="rounded-lg bg-[#f6f7f3] px-4 py-3 text-sm text-ink-700" data-steps="square">
            <summary className="cursor-pointer font-semibold text-ink-900">How to connect Square (for the check only)</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed">
              <li>Sign in at developer.squareup.com and open (or create) an application for RenoFlip.</li>
              <li>Open its Credentials page. For a first try use the <b>Sandbox</b> tab and copy the Sandbox access token; for your real business use the Production tab.</li>
              <li>In Vercel add <code>SQUARE_ACCESS_TOKEN</code> with the token, Production only. For a sandbox token also add <code>SQUARE_ENVIRONMENT</code> with the value <code>sandbox</code>.</li>
              <li>Redeploy, then press Check connection here: it lists your business and locations, and changes nothing.</li>
            </ol>
          </details>
        </section>
      </div>
    </div>
  );
}
