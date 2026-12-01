"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Report } from "@/lib/engine/types";
import { isDemoProvider } from "@/lib/data/demo";
import { ResultView } from "@/components/report/result-view";
import { OwnResult } from "@/components/report/own-result";
import type { NoSalesBase } from "@/lib/engine/own-resale";

function Field(props: { id: string; label: string; value: string | number; onChange: (v: string) => void; placeholder?: string; prefix?: string; suffix?: string; className?: string }) {
  return (
    <div className={props.className}>
      <label className="label" htmlFor={props.id}>
        {props.label}
      </label>
      <div className="flex items-center rounded-[10px] border border-[#dde0dc] bg-white focus-within:border-ink-950 focus-within:shadow-[0_0_0_3px_rgb(16_24_32_/_0.1)]">
        {props.prefix && <span className="pl-3 text-sm text-ink-400">{props.prefix}</span>}
        <input id={props.id} className="w-full bg-transparent px-3 py-2.5 text-[15px] font-semibold text-ink-900 outline-none placeholder:font-normal placeholder:text-[#98a0a3]" value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} inputMode="numeric" />
        {props.suffix && <span className="pr-3 text-sm text-ink-400">{props.suffix}</span>}
      </div>
    </div>
  );
}

const dollars = (text: string) => Number(text.replace(/[^0-9.]/g, ""));

/**
 * Quick numbers: no photos, assumptions to change. The lender's terms and the buying, holding and selling costs are
 * the person's own (My numbers) or the typical ones; the target starts on theirs, and the project length follows the
 * size of the renovation unless it is typed. Where no data provider is connected: the deal math on the demo's made-up
 * house, a renovation priced from its condition, every number marked DEMO. Where real sold prices are connected
 * (`own`, 2026-11-30): the person's own figures and nothing made up, the price, the renovation and the resale value
 * they expect.
 */
export function Evaluator({ initial, initialProvider, target = 60000, mine = false, own = false }: { initial: Report | null; initialProvider: string; target?: number; mine?: boolean; own?: boolean }) {
  const [askingPrice, setAskingPrice] = useState(own ? Number.NaN : 749000);
  const [rehab, setRehab] = useState<string>("");
  // Own numbers: the resale value the person expects, and the result worked from it.
  const [resale, setResale] = useState<string>("");
  const [ownResult, setOwnResult] = useState<{ base: NoSalesBase; resale: number; run: number } | null>(null);
  const [targetProfit, setTargetProfit] = useState(target);
  const [holdingMonths, setHoldingMonths] = useState<string>("");
  const [report, setReport] = useState<Report | null>(initial);
  // The renovation figure the shown result was run with (null: the condition's estimate), so its plan tab says so.
  const [ranRehab, setRanRehab] = useState<number | null>(null);
  // Where the numbers on screen came from; "synthetic" is made-up data, and everything below is marked DEMO.
  const [provider, setProvider] = useState(initialProvider);
  const demo = isDemoProvider(provider);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/evaluate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(own ? { resale: dollars(resale) } : { address: "synthetic demo property" }),
          deal: {
            askingPrice,
            rehab: rehab === "" ? undefined : dollars(rehab),
            targetProfit,
            // Empty: the months My numbers gives the size of the renovation. A typed "six" is not a number, and the server says so.
            holdingMonths: holdingMonths.trim() === "" ? undefined : Number(holdingMonths),
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? res.statusText);
      if (own) {
        if (!json.base || typeof json.resale !== "number") throw new Error("The numbers could not be run. Try again.");
        setOwnResult((was) => ({ base: json.base, resale: json.resale, run: (was?.run ?? 0) + 1 }));
        return;
      }
      setReport(json.report);
      setRanRehab(rehab === "" ? null : dollars(rehab));
      setProvider(json.demo === false && typeof json.provider === "string" ? json.provider : "synthetic");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [askingPrice, rehab, targetProfit, holdingMonths, own, resale]);
  // Own numbers need all three: a price, a renovation and a resale value. (The demo prices the renovation itself.)
  const ready = !own || (askingPrice > 0 && rehab.trim() !== "" && dollars(rehab) >= 0 && dollars(resale) > 0);

  return (
    <div className="space-y-8">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        // Your own numbers: the three money fields on a row of their own, wide enough for their whole placeholders (round
        // 2 of the design, 2026-12-01: seven to a row cut them to "What you wo"), then the target, the length and the button.
        className="card grid grid-cols-2 gap-4 p-5 shadow-[0_8px_30px_#10182008] sm:p-6 md:grid-cols-6 print:hidden"
        data-quick-form
        data-quick-mode={own ? "own" : "demo"}
      >
        <Field id="asking" label="Purchase price" prefix="$" value={Number.isFinite(askingPrice) ? askingPrice : ""} onChange={(v) => setAskingPrice(v.trim() === "" ? Number.NaN : dollars(v))} placeholder={own ? "What you would pay" : undefined} className={own ? "md:col-span-2" : undefined} />
        <Field id="rehab" label="Renovation" prefix="$" value={rehab} onChange={setRehab} placeholder={own ? "What the work will cost" : "auto"} className={own ? "md:col-span-2" : undefined} />
        {own && <Field id="resale" label="Resale value after the work" prefix="$" value={resale} onChange={setResale} placeholder="What you expect it to sell for" className="col-span-2" />}
        <Field id="target" label="Target profit" prefix="$" value={targetProfit} onChange={(v) => setTargetProfit(Number(v))} className={own ? "md:col-span-2" : undefined} />
        <Field id="hold" label="Project length" suffix="mo" value={holdingMonths} onChange={setHoldingMonths} placeholder="auto" />
        <p className="col-span-2 self-end text-xs leading-snug text-ink-500 md:col-span-1" data-quick-numbers>
          {mine ? "Your lender and costs: " : "Typical lender and costs: "}
          <Link href="/app/numbers" className="font-semibold text-ink-700 underline underline-offset-2">
            My numbers
          </Link>
        </p>
        <div className={`flex items-end ${own ? "col-span-2" : ""}`}>
          <button type="submit" disabled={busy || !ready} className="btn-accent w-full">
            {busy ? "Running…" : "Run the numbers"}
          </button>
        </div>
      </form>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {own && ownResult && (
        <OwnResult
          base={ownResult.base}
          resale={ownResult.resale}
          quick
          conditionFrom="record"
          title="Your numbers"
          subtitle="Your own figures: no house was looked up, and nothing here is checked against sold homes."
          rehabTyped={ownResult.base.terms.rehab}
          priceWhat="The price you entered"
          targetSet
          // Keyed on the run: new numbers open the Studio on them, not on the last run's scenario.
          key={ownResult.run}
          save={{ kind: "new", payload: {} }}
        />
      )}

      {!own && report && (
        <ResultView
          report={report}
          demo={demo}
          untested={false}
          conditionFrom="record"
          title="The demo house"
          subtitle="A made-up house in a made-up area: the numbers show how the deal math works, not what a real house is worth."
          rehabTyped={ranRehab}
          priceWhat="The price you entered"
          targetSet
          // Keyed on the run: new numbers open the Studio on them, not on the last run's scenario.
          key={`${report.deal.purchasePrice}-${report.deal.profit}-${report.deal.maxAllowableOffer}`}
          save={{ kind: "new", payload: { report, provider } }}
        />
      )}
    </div>
  );
}
