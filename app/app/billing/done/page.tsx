import { Landed } from "@/components/billing/landed";

export const metadata = { title: "Payment" };
export const dynamic = "force-dynamic";

/**
 * Where Stripe's checkout sends the person back. Nothing is granted by arriving here, with any address: what was
 * bought is granted only by Stripe's signed event (lib/billing/webhook.ts), and this page shows it once it is recorded.
 */
export default async function BillingDonePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const raw = Array.isArray(params.session_id) ? params.session_id[0] : params.session_id;
  const sessionId = raw && /^cs_[A-Za-z0-9_]{6,200}$/.test(raw) ? raw : "";
  // What was bought, as the checkout's own return address says: the page waits for that, not for anything else.
  const kind = params.kind === "plan" ? "plan" : params.kind === "report" ? "report" : null;
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6" data-billing-done>
      <div>
        <p className="eyebrow mb-2.5">Plan &amp; billing</p>
        <h1 className="page-title">Your payment</h1>
      </div>
      <Landed sessionId={sessionId} kind={kind} />
    </div>
  );
}
