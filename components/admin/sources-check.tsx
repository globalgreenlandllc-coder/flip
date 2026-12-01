"use client";

import { useState, useTransition } from "react";
import { checkListingSources, type SourcesAnswer } from "@/app/app/admin/sources/actions";
import { VERDICT_WORDS, type SourceRow, type SourceVerdict } from "@/lib/listing/source-words";

const TONE: Record<SourceVerdict, string> = {
  works: "bg-[#e3f1dc] text-[#2f5a24]",
  blocked: "bg-[#f8e1dc] text-[#8a2c1c]",
  "not-this-home": "bg-[#fbeed0] text-[#7a4f05]",
  "no-photos": "bg-[#fbeed0] text-[#7a4f05]",
  "not-found": "bg-ink-100 text-ink-700",
  robots: "bg-ink-100 text-ink-700",
  "no-way": "bg-ink-100 text-ink-700",
  "needs-mls": "bg-ink-100 text-ink-700",
  failed: "bg-[#f8e1dc] text-[#8a2c1c]",
  "out-of-time": "bg-ink-100 text-ink-700",
};

const seconds = (ms: number) => (ms < 1000 ? "under 1 s" : `${(ms / 1000).toFixed(1)} s`);

/**
 * Admin → Listing sources' form and its answer: the address (and, when known, the asking price and the MLS number),
 * one button, and a line per site. The server reads the form again before any site is asked (app/app/admin/sources/
 * actions.ts).
 */
export function SourcesCheck({ start }: { start: { address: string; mls: string; price: string } }) {
  const [address, setAddress] = useState(start.address);
  const [mls, setMls] = useState(start.mls);
  const [price, setPrice] = useState(start.price);
  const [answer, setAnswer] = useState<SourcesAnswer | null>(null);
  const [pending, run] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const asking = Number(price.replace(/[^0-9]/g, ""));
    run(async () => {
      try {
        setAnswer(await checkListingSources({ address, mls: mls.trim() || undefined, price: asking > 0 ? asking : undefined }));
      } catch {
        setAnswer({ ok: false, error: "The check could not reach RenoFlip just now. Try again in a minute." });
      }
    });
  };

  const rows = answer?.ok ? answer.rows : [];
  const working = rows.filter((r) => r.verdict === "works");

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={submit} className="card flex flex-col gap-4 p-5" data-sources-form>
        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <label htmlFor="sources-address" className="label">Address</label>
            <input id="sources-address" className="input" maxLength={160} placeholder="2422 126th Ave NE, Bellevue, WA 98005" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div className="min-w-0">
            <label htmlFor="sources-price" className="label">Asking price <span className="font-normal text-ink-500">(if known)</span></label>
            <input id="sources-price" className="input" inputMode="numeric" maxLength={12} placeholder="1499000" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div className="min-w-0">
            <label htmlFor="sources-mls" className="label">MLS number <span className="font-normal text-ink-500">(if known)</span></label>
            <input id="sources-mls" className="input" maxLength={20} placeholder="2571668" value={mls} onChange={(e) => setMls(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={pending || !address.trim()} aria-busy={pending || undefined} data-sources-run>
            {pending ? "Checking…" : "Check sources"}
          </button>
          <span className="text-xs text-ink-500" role="status" aria-live="polite" data-sources-status>
            {pending ? "Asking each site, one after another: up to 45 seconds." : "The address, the asking price and the MLS number are filled in when you open this from a home in Find deals."}
          </span>
        </div>
      </form>

      {answer && !answer.ok ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-sources-error>
          {answer.error}
        </p>
      ) : null}

      {answer?.ok ? (
        <section className="flex flex-col gap-3" data-sources-answer>
          <p className="text-sm text-ink-900" data-sources-summary>
            {working.length ? (
              <>
                <strong>Works for this home:</strong> {working.map((r) => r.label).join(", ")}.
              </>
            ) : (
              <strong>No site gave this home&apos;s listing with photos.</strong>
            )}{" "}
            <span className="text-ink-500">
              {answer.left} check{answer.left === 1 ? "" : "s"} left this hour.
            </span>
          </p>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Site</th>
                  <th className="px-4 py-3 font-semibold">Answer</th>
                  <th className="px-4 py-3 font-semibold">What happened</th>
                  <th className="px-4 py-3 text-right font-semibold">Photos</th>
                  <th className="px-4 py-3 text-right font-semibold">Time</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Row key={r.id} r={r} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-500">
            &quot;Works&quot; means the page RenoFlip&apos;s server found is this home&apos;s (same number, street, zip and, when given, a price within 15%) and photos could be read from it. A site that works for one home may not for the next: check a few.
          </p>
        </section>
      ) : null}
    </div>
  );
}

function Row({ r }: { r: SourceRow }) {
  return (
    <tr className="border-t border-ink-100 align-top" data-sources-row={r.id} data-sources-verdict={r.verdict}>
      <td className="px-4 py-3">
        <div className="font-semibold text-ink-950">{r.label}</div>
        <div className="text-xs text-ink-500">{r.method}</div>
      </td>
      <td className="px-4 py-3">
        <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[r.verdict]}`}>{VERDICT_WORDS[r.verdict]}</span>
        {r.status !== null ? <div className="mt-1 text-xs text-ink-500">HTTP {r.status}</div> : null}
      </td>
      <td className="px-4 py-3 text-ink-700">
        <div>{r.why}.</div>
        {r.pageAddress && r.verdict !== "works" ? <div className="mt-1 text-xs text-ink-500">The page said: {r.pageAddress}</div> : null}
        {r.tried ? (
          <a href={r.tried} target="_blank" rel="noreferrer noopener" className="mt-1 block break-all text-xs text-ink-500 underline" data-sources-tried>
            {r.tried}
          </a>
        ) : null}
      </td>
      <td className="px-4 py-3 text-right tabular-nums">{r.photos || "—"}</td>
      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-ink-500">
        {r.requests ? seconds(r.ms) : "—"}
        {r.requests ? <div className="text-xs">{r.requests} request{r.requests === 1 ? "" : "s"}</div> : null}
      </td>
    </tr>
  );
}
