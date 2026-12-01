"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveDealStage } from "@/app/app/deals/actions";
import { FACT_FIELDS, PIPELINE, STAGE_INFO, howItWent, keptFor, type Estimate, type Stage, type StageFacts } from "@/lib/deal-stages";
import { money } from "@/components/ui/format";
import { StageFactsForm } from "./stage-control";

const DAY = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "a", "a and b", "a, b and c". */
const inWords = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** One stage's facts in a few words: "$425,000 · Dec 3, 2026". */
function factWords(stage: Stage, facts: StageFacts): string | null {
  const f = facts[stage];
  if (!f) return null;
  const parts = FACT_FIELDS[stage].flatMap((field) => {
    const v = f[field.key];
    if (v === undefined) return [];
    return [`${field.short} ${field.kind === "money" ? money(Number(v)) : DAY(String(v))}`];
  });
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Under a saved deal's title (2026-12-01, deal stages): what the person noted at each stage so far, in one line; and on
 * a completed deal, how it went against the estimate (lib/deal-stages.ts howItWent): only what they entered is
 * compared, nothing is worked out from a figure they did not enter, what is missing is asked for with the details form
 * right there, and an estimate the deal was saved without is shown as missing, never asked for.
 */
export function StageNote({ dealId, stage, facts, version, estimate }: { dealId: string; stage: Stage; facts: StageFacts; version: number; estimate: Estimate }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const noted = PIPELINE.filter((s) => s !== "saved").map((s) => ({ s, words: factWords(s, facts) })).filter((n) => n.words);

  if (stage !== "completed") {
    if (noted.length === 0) return null;
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-relaxed text-ink-500" data-stage-facts>
        {noted.map((n) => (
          <span key={n.s}>
            <span className="font-semibold text-ink-700">{STAGE_INFO[n.s].label}:</span> {n.words}
          </span>
        ))}
      </p>
    );
  }

  const went = howItWent(estimate, facts);
  const lacking = went.rows.some((r) => r.estimate === null);
  return (
    <section className="rounded-[14px] border border-desk-line bg-white p-4 sm:p-5" aria-labelledby="went-title" data-how-it-went>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="went-title" className="text-[15px] font-bold tracking-tight text-ink-950">
          How did it go?
        </h2>
        <p className="text-xs text-ink-500">Your figures against the estimate this deal was saved with.</p>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[22rem] text-sm" data-how-it-went-table>
          <thead>
            <tr className="text-left text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
              <th className="py-1.5 pr-3 font-bold">&nbsp;</th>
              <th className="py-1.5 pr-3 text-right font-bold">Estimate</th>
              <th className="py-1.5 pr-3 text-right font-bold">Yours</th>
              <th className="py-1.5 text-right font-bold">Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200 border-t border-ink-200">
            {went.rows.map((r) => {
              const diff = r.actual === null || r.estimate === null ? null : r.actual - r.estimate;
              return (
                <tr key={r.key} data-went-row={r.key}>
                  <th scope="row" className="py-2 pr-3 text-left font-semibold text-ink-900">
                    {r.label}
                    {r.note && <span className="block text-[11px] font-normal text-ink-500">{r.note}</span>}
                  </th>
                  <td className="tabular py-2 pr-3 text-right text-ink-700" data-went-estimate>
                    {r.estimate === null ? <span className="text-ink-400">—</span> : money(r.estimate)}
                  </td>
                  <td className="tabular py-2 pr-3 text-right font-semibold text-ink-950" data-went-actual>
                    {r.actual === null ? <span className="font-normal text-ink-400">not entered</span> : money(r.actual)}
                  </td>
                  <td className="tabular py-2 text-right text-ink-700" data-went-diff>
                    {diff === null ? "—" : `${diff > 0 ? "+" : diff < 0 ? "−" : ""}${money(Math.abs(diff))}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {lacking && (
        <p className="mt-2 text-xs text-ink-500" data-how-it-went-partial>
          A “—” under Estimate: this deal was saved without that estimate, so that line shows your figure only.
        </p>
      )}
      {went.missing.length > 0 && !adding && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-700" data-how-it-went-missing>
          <span>Add {inWords(went.missing)} to compare.</span>
          <button type="button" onClick={() => setAdding(true)} className="font-bold text-ink-950 underline underline-offset-4" data-how-it-went-add>
            Add the details
          </button>
        </p>
      )}
      {adding && (
        <div className="mt-3 border-t border-ink-200 pt-3">
          <StageFactsForm
            stage="completed"
            kept={keptFor("completed", facts)}
            busy={busy}
            error={error}
            submitLabel="Save the details"
            allowSkip={false}
            onDone={(typed) =>
              start(async () => {
                setError(null);
                try {
                  const r = await moveDealStage(dealId, "completed", "completed", typed ?? undefined, version);
                  if (!r.ok) {
                    setError(r.error);
                    return;
                  }
                  setAdding(false);
                  router.refresh();
                } catch {
                  setError("The details could not be saved just now. Try again.");
                }
              })
            }
            onCancel={() => {
              setAdding(false);
              setError(null);
            }}
          />
        </div>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-ink-500">Only what you entered is compared. RenoFlip keeps these figures with your deal; they are yours.</p>
    </section>
  );
}
