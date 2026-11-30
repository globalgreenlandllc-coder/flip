"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

interface Status {
  landed: boolean;
  report: { credits: number; status: string } | null;
  plan: { until: string } | null;
  usage: { used: number; limit: number; credits?: number } | null;
  test: boolean;
}

/**
 * The page a person comes back to from Stripe's checkout. It grants nothing: it asks, every two seconds for up to two
 * minutes, whether Stripe's own event has been recorded (GET /api/v1/billing/status), and says so when it has.
 */
export function Landed({ sessionId, kind }: { sessionId: string; kind: "plan" | "report" | null }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const tries = useRef(0);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function ask() {
      if (stop) return;
      tries.current += 1;
      try {
        const res = await fetch(`/api/v1/billing/status?session_id=${encodeURIComponent(sessionId)}${kind ? `&kind=${kind}` : ""}`, { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as Status | null;
        if (!stop && res.ok && json) {
          setStatus(json);
          if (json.landed) return;
        }
      } catch {
        /* asked again */
      }
      if (stop) return;
      if (tries.current >= 60) setGaveUp(true);
      else timer = setTimeout(ask, 2_000);
    }
    void ask();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId, kind]);

  if (status?.landed) {
    return (
      <div className="card flex flex-col gap-3 p-6 sm:p-8" data-landed="yes" role="status">
        <h2 className="text-xl font-bold tracking-tight text-ink-950">Recorded. Thank you.</h2>
        <p className="text-sm leading-relaxed text-ink-700" data-landed-what>
          {status.report ? `Your report is paid for: ${status.report.credits} more full analys${status.report.credits === 1 ? "is" : "es"}, used after your month's own are spent.` : null}
          {!status.report && status.plan ? `Your monthly plan is on, paid until ${new Date(`${status.plan.until}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}.` : null}
          {status.usage ? ` You have used ${status.usage.used} of ${status.usage.limit} analyses${status.usage.credits ? `, with ${status.usage.credits} report credit${status.usage.credits === 1 ? "" : "s"} left` : ""}.` : ""}
        </p>
        {status.test && <p className="text-xs font-semibold text-amber-900">TEST MODE: no real money moved.</p>}
        <div className="mt-2 flex flex-wrap gap-3">
          <Link href="/app/analyze" className="btn-accent">
            Analyze a house
          </Link>
          <Link href="/app/billing" className="btn-secondary">
            Plan &amp; billing
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="card flex flex-col gap-3 p-6 sm:p-8" data-landed={gaveUp ? "late" : "waiting"} role="status">
      <h2 className="text-xl font-bold tracking-tight text-ink-950">{gaveUp ? "Not recorded yet." : "Recording your payment…"}</h2>
      <p className="text-sm leading-relaxed text-ink-700">
        {gaveUp
          ? "Stripe has not told RenoFlip about this payment yet. If you paid, it will show under Plan & billing as soon as Stripe's notice arrives; you are not charged twice for waiting, and you do not need to pay again."
          : "Stripe tells RenoFlip when a payment went through, usually within a few seconds. This page waits for that and gives nothing by itself."}
      </p>
      <Link href="/app/billing" className="text-sm font-semibold text-ink-900 underline underline-offset-2">
        Plan &amp; billing
      </Link>
    </div>
  );
}
