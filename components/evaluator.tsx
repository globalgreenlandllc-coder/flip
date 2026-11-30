"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Report } from "@/lib/engine/types";
import { isDemoProvider } from "@/lib/data/demo";
import { ResultView } from "@/components/report/result-view";

function Field(props: { id: string; label: string; value: string | number; onChange: (v: string) => void; placeholder?: string; prefix?: string; suffix?: string }) {
  return (
    <div>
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

/**
 * Quick numbers: no photos, a renovation priced from the condition on record, assumptions to change. The lender's
 * terms and the buying, holding and selling costs are the person's own (My numbers) or the typical ones; the target
 * starts on theirs, and the project length follows the size of the renovation unless it is typed.
 */
export function Evaluator({ initial, initialProvider, target = 60000, mine = false }: { initial: Report | null; initialProvider: string; target?: number; mine?: boolean }) {
  const [askingPrice, setAskingPrice] = useState(749000);
  const [rehab, setRehab] = useState<string>("");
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
          address: "synthetic demo property",
          deal: {
            askingPrice,
            rehab: rehab === "" ? undefined : Number(rehab),
            targetProfit,
            // Empty: the months My numbers gives the size of the renovation. A typed "six" is not a number, and the server says so.
            holdingMonths: holdingMonths.trim() === "" ? undefined : Number(holdingMonths),
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? res.statusText);
      setReport(json.report);
      setRanRehab(rehab === "" ? null : Number(rehab));
      setProvider(json.demo === false && typeof json.provider === "string" ? json.provider : "synthetic");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [askingPrice, rehab, targetProfit, holdingMonths]);

  return (
    <div className="space-y-8">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        className="card grid grid-cols-2 gap-4 p-5 shadow-[0_8px_30px_#10182008] sm:p-6 md:grid-cols-6 print:hidden"
        data-quick-form
      >
        <Field id="asking" label="Purchase price" prefix="$" value={askingPrice} onChange={(v) => setAskingPrice(Number(v))} />
        <Field id="rehab" label="Renovation" prefix="$" value={rehab} onChange={setRehab} placeholder="auto" />
        <Field id="target" label="Target profit" prefix="$" value={targetProfit} onChange={(v) => setTargetProfit(Number(v))} />
        <Field id="hold" label="Project length" suffix="mo" value={holdingMonths} onChange={setHoldingMonths} placeholder="auto" />
        <p className="col-span-2 self-end text-xs leading-snug text-ink-500 md:col-span-1" data-quick-numbers>
          {mine ? "Your lender and costs: " : "Typical lender and costs: "}
          <Link href="/app/numbers" className="font-semibold text-ink-700 underline underline-offset-2">
            My numbers
          </Link>
        </p>
        <div className="flex items-end">
          <button type="submit" disabled={busy} className="btn-accent w-full">
            {busy ? "Running…" : "Run the numbers"}
          </button>
        </div>
      </form>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {report && (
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
