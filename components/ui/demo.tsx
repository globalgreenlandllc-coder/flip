import { DEMO_WARNING, NO_SALES_NOTE, REAL_NOTE, DEMO_LIST_WHERE_REAL } from "@/lib/data/demo";

/**
 * How the app says "this number is not real". A result built on made-up
 * market data carries this tag on each price: on the verdict, on each
 * headline number, on each block that is built from them. See lib/data
 * isDemoProvider.
 */
export function DemoTag({ className = "" }: { className?: string }) {
  return (
    <span title="Made-up sales data, not a real valuation" className={`inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none tracking-wider text-amber-800 ${className}`}>
      Demo
    </span>
  );
}

/**
 * "This figure rests on rough rates" (Deal Studio's advisor, 2026-11-28): a resale estimated for a scope from the plan's
 * placeholder shares of the uplift, not measured from the sold homes. Beside DEMO, never instead of it. (On real sold prices EstMark stands for it.)
 */
export function EstimateTag({ className = "" }: { className?: string }) {
  return (
    <span title="Estimated with placeholder rates for what each part adds; not measured from these sales" className={`inline-block rounded bg-[#e8eef7] px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none tracking-wider text-[#2d4a73] ${className}`} data-estimate-tag>
      Estimate
    </span>
  );
}

/**
 * "est." beside a figure that rests on RenoFlip's resale estimate from real sold prices (2026-11-30). One small mark in
 * place of the word UNTESTED on every number, which read as "not real" (the owner: "users will think its demo not real
 * just exsemple"): the sold prices are real, and the figure is an estimate built on them. How solid that estimate is
 * for this house is said once, on the resale (components/report/confidence.tsx). It also stands
 * for what ESTIMATE said beside such a figure (a resale worked out with placeholder shares of what each part adds):
 * one mark, never two. What it means is its title, and is read out to a screen reader.
 */
export function EstMark({ className = "", onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <span title={REAL_NOTE.mark} className={`inline-block rounded px-1 py-0.5 align-middle text-[10px] font-semibold lowercase leading-none tracking-normal ${onDark ? "bg-white/15 text-white" : "bg-ink-100 text-ink-700"} ${className}`} data-est-mark>
      <span aria-hidden>est.</span>
      <span className="sr-only">estimate from real sold prices</span>
    </span>
  );
}

/**
 * The notice over a demo result. `why`: when real sold prices are connected
 * and this result could not have them, the sentence that says so comes
 * first (lib/data/house-data.ts Fallback).
 */
export function DemoBanner({ kind = "analysis", why, realDataOn = false }: { kind?: "analysis" | "quick" | "list"; why?: string; /** The list, where real sold prices are connected: a new analysis gives a real result. */ realDataOn?: boolean }) {
  const [, ...rest] = DEMO_WARNING[kind].split(". ");
  return (
    <div role="note" data-demo-banner className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">Demo numbers, not a real valuation</p>
      {why && (
        <p className="mt-1 font-medium leading-relaxed" data-demo-why>
          {why}
        </p>
      )}
      <p className="mt-1 leading-relaxed">{rest.join(". ")}</p>
      {kind === "list" && realDataOn && (
        <p className="mt-1 leading-relaxed" data-demo-list-real>
          {DEMO_LIST_WHERE_REAL}
        </p>
      )}
    </div>
  );
}

/**
 * The note over a list of deals some of which are estimates from real sold prices. (Its name is from when each such
 * deal said UNTESTED; it is kept so the pages that show it need no change.) A single result carries no note of the
 * kind since 2026-11-30: it says how solid its own comparable sales are, on the resale itself.
 */
export function UntestedBanner({ kind = "analysis" }: { kind?: "analysis" | "list" }) {
  if (kind === "analysis") return null;
  return (
    <p role="note" data-real-list-note className="rounded-xl border border-ink-200 bg-white px-4 py-3 text-sm leading-relaxed text-ink-700">
      {REAL_NOTE.list}
    </p>
  );
}

/**
 * The note at the top of a result that has no sold prices behind it: why (the provider's own reason, when a house was
 * looked up), what is shown, and what the person can do. `quick`: Quick numbers on the person's own figures.
 */
export function NoSalesNote({ why, quick = false, worked = false }: { why?: string; quick?: boolean; worked?: boolean }) {
  return (
    <div role="note" data-no-sales-note className="rounded-xl border border-[#d9dfe6] bg-[#f4f6f9] p-4 text-sm leading-relaxed text-ink-900">
      <p className="font-semibold">{quick ? "Your own numbers" : "No sold prices were found for this house"}</p>
      {why && !quick && (
        <p className="mt-1" data-no-sales-why>
          {why}
        </p>
      )}
      <p className="mt-1 text-ink-700">
        {quick
          ? NO_SALES_NOTE.quick
          : worked
            ? "Nothing here is made up in their place. The photo reading and the renovation's cost are real; the resale value is the one you entered, and the offer and the profit are worked from it. This analysis counted toward your month: the photos were read."
            : NO_SALES_NOTE.analysis}
      </p>
    </div>
  );
}
