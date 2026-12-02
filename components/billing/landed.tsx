"use client";

import { allowanceWords } from "@/lib/usage/limits";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** When a single analysis bought is used: after what the person has first (a plan's cycle, an admin's month, the free one). */
function usedWhen(u: Status["usage"]): string {
  if (!u) return "when you run one";
  if (u.plan === "plan") return "after your billing cycle's own are spent";
  if (u.limit > 0) return "after your own month's are spent";
  if (u.first && u.first.used < u.first.allowance) return "after your free one";
  return "the next time you run one";
}

interface Status {
  landed: boolean;
  report: { credits: number; status: string } | null;
  /** ZIP codes this payment opened in Find deals, and until when (lib/billing/zip-pass.ts). */
  zip?: { status: string; zips: { zip: string; until: string; open: boolean }[] } | null;
  plan: { until: string } | null;
  usage: { used: number; limit: number; credits?: number; first?: { allowance: number; used: number }; resetsOn: string; plan?: "free" | "plan" } | null;
  test: boolean;
}

/**
 * The page a person comes back to from Stripe's checkout. It grants nothing: it asks, every two seconds for up to two
 * minutes, whether Stripe's own event has been recorded (GET /api/v1/billing/status), and says so when it has.
 */
export function Landed({ sessionId, kind, searchZips = [] }: { sessionId: string; kind: "plan" | "report" | "zip" | null; /** ZIP codes: every ZIP code of the search they were bought for, to go back to it. */ searchZips?: string[] }) {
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

  if (status?.landed && status.zip) {
    const zips = status.zip.zips.filter((z) => z.open);
    const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
    return (
      <div className="card flex flex-col gap-3 p-6 sm:p-8" data-landed="yes" data-landed-kind="zip" role="status">
        <h2 className="text-xl font-bold tracking-tight text-ink-950">Recorded. Thank you.</h2>
        <p className="text-sm leading-relaxed text-ink-700" data-landed-what>
          {zips.length
            ? `${zips.length === 1 ? `ZIP code ${zips[0].zip} is` : `ZIP codes ${zips.map((z) => z.zip).join(", ")} are`} open in Find deals until ${day(zips.reduce((a, z) => (z.until < a ? z.until : a), zips[0].until))}. Search ${zips.length === 1 ? "it" : "them"} as often as you like until then.`
            : "This payment was refunded or disputed, so its ZIP codes are closed."}
        </p>
        {status.test && <p className="text-xs font-semibold text-amber-900">TEST MODE: no real money moved.</p>}
        <div className="mt-2 flex flex-wrap gap-3">
          {zips.length > 0 && (
            // Back to the search they were bought for, where it holds them all (its other ZIP codes were open already).
            <Link href={`/app/find?zips=${encodeURIComponent((zips.every((z) => searchZips.includes(z.zip)) ? searchZips : zips.map((z) => z.zip)).join(","))}`} className="btn-accent" data-landed-search>
              {searchZips.length > zips.length && zips.every((z) => searchZips.includes(z.zip)) ? "Back to your search" : `Search ${zips.length === 1 ? zips[0].zip : "them"} now`}
            </Link>
          )}
          <Link href="/app/billing" className="btn-secondary">
            Plan &amp; billing
          </Link>
        </div>
      </div>
    );
  }
  if (status?.landed) {
    return (
      <div className="card flex flex-col gap-3 p-6 sm:p-8" data-landed="yes" role="status">
        <h2 className="text-xl font-bold tracking-tight text-ink-950">Recorded. Thank you.</h2>
        <p className="text-sm leading-relaxed text-ink-700" data-landed-what>
          {status.report ? `Your single analysis is paid for: ${status.report.credits === 1 ? "one more full analysis" : `${status.report.credits} more full analyses`}, used ${usedWhen(status.usage)}.` : null}
          {!status.report && status.plan ? `Your monthly plan is on, paid until ${new Date(`${status.plan.until}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}.` : null}
          {status.usage ? ` ${allowanceWords(status.usage)}.` : ""}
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
