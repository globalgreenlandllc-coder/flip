"use client";

import { useMemo, useState, useTransition } from "react";
import { FACTOR_BOUNDS, UNIT_WORDS, editError, farFromResearched, researchedRow, type PriceList, type PriceRow } from "@/lib/engine/prices";
import { PREVIEW_LABELS, REFERENCE_WORDS, previewOf, type ListPreview } from "@/lib/pricing/preview";
import { CONFIDENCE_WORDS } from "@/lib/pricing/words";
import { resetPrice, savePrice, saveRegionFactor } from "@/app/app/admin/prices/actions";

export interface HistoryRow {
  id: number;
  when: string;
  who: string;
  what: string;
  factor: boolean;
  kind: "edit" | "reset";
  rowId: string;
  before: { price: number; low: number; high: number; labor: number };
  after: { price: number; low: number; high: number; labor: number };
}

/** "$35,000", "$4.50": a price of the list, with cents only where it has them. */
const usd = (n: number) => (Number.isFinite(n) ? (Number.isInteger(n) ? `$${n.toLocaleString("en-US")}` : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`) : "—");
const whole = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const per = (r: PriceRow) => (r.unit === "flat" ? "flat" : UNIT_WORDS[r.unit].per);
const read = (text: string) => {
  const n = Number(text.replace(/[$,%\s]/g, ""));
  return text.trim() !== "" && Number.isFinite(n) ? n : NaN;
};

const GROUPS: [string, string][] = [
  ["kitchen", "Kitchen"], ["baths", "Bathrooms"], ["flooring", "Floors"], ["paint", "Interior paint"], ["exterior", "Exterior"], ["landscaping", "Yard"],
  ["windows", "Windows"], ["roof", "Roof"], ["electrical", "Electrical"], ["plumbing", "Plumbing"], ["hvac", "Heating"], ["basement", "Basement"],
];

interface Draft {
  id: string;
  price: string;
  low: string;
  high: string;
  labor: string;
}

/** A row with a draft's values in place of its own, and why the draft cannot be saved (null when it can). */
function drafted(row: PriceRow, d: Draft): { row: PriceRow; error: string | null } {
  const v = { price: read(d.price), low: read(d.low), high: read(d.high), labor: read(d.labor) / 100 };
  const error = editError(row, v);
  return { row: error ? row : { ...row, ...v }, error };
}

const same = (a: PriceRow, b: PriceRow) => a.price === b.price && a.low === b.low && a.high === b.high && Math.abs(a.labor - b.labor) < 1e-9;

/**
 * The renovation price list as the owner works on it (Admin → Renovation prices): every job and level with its unit,
 * price, typical range, labor share, how sure the researched value is and where it comes from; an edit with a preview
 * of what it does to a typical house and a confirm that says the change in words; the list's history.
 */
export function PriceTable({ list, history, historyTotal, updated, readOnly }: { list: PriceList; history: HistoryRow[]; historyTotal: number; updated: string; readOnly: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [resetting, setResetting] = useState<string | null>(null);
  const [factor, setFactor] = useState<string | null>(null);
  const [factorStep, setFactorStep] = useState<"edit" | "confirm">("edit");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [meanIt, setMeanIt] = useState(false);
  // With a region factor set, every price is used multiplied by it: the confirm says so.
  const withFactor = Math.abs(list.factor - 1) > 1e-9 ? ` (used × ${list.factor.toFixed(2)} with the region factor)` : "";
  const [busy, start] = useTransition();

  const edited = useMemo(() => new Set(list.edited), [list.edited]);
  const now = useMemo(() => previewOf(list), [list]);
  const editingRow = draft ? list.rows.find((r) => r.id === draft.id) : undefined;
  const next = editingRow && draft ? drafted(editingRow, draft) : null;
  // What the list would give with the change on screen: the row being edited, the row being reset, or the factor.
  const after: ListPreview | null = useMemo(() => {
    if (next && !next.error) return previewOf({ ...list, rows: list.rows.map((r) => (r.id === next.row.id ? next.row : r)) });
    if (resetting) {
      const was = researchedRow(resetting);
      return was ? previewOf({ ...list, rows: list.rows.map((r) => (r.id === resetting ? was : r)) }) : null;
    }
    if (factor !== null) {
      const f = read(factor);
      return f >= FACTOR_BOUNDS.min && f <= FACTOR_BOUNDS.max ? previewOf({ ...list, factor: f }) : null;
    }
    return null;
  }, [list, next, resetting, factor]);

  const toCheck = list.rows.filter((r) => r.confidence !== "good" && !edited.has(r.id)).length;
  const close = () => {
    setDraft(null);
    setResetting(null);
    setFactor(null);
    setStep("edit");
    setFactorStep("edit");
    setError(null);
    setMeanIt(false);
  };
  const run = (what: string, call: () => Promise<{ ok: true; version: number } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      const res = await call();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      close();
      setDone(what);
    });

  const moved = (k: keyof ListPreview) => after !== null && Math.abs(after[k] - now[k]) >= 0.5;
  const movedWords = () =>
    after === null
      ? ""
      : PREVIEW_LABELS.filter(([k]) => moved(k))
          .map(([k, label]) => `${label} ${whole(now[k])} → ${whole(after[k])}`)
          .join("; ");

  const renderRow = (r: PriceRow) => {
    const isEdited = edited.has(r.id);
    const check = r.confidence !== "good" && !isEdited;
    const open = draft?.id === r.id;
    const was = researchedRow(r.id);
    return (
      <li key={r.id} className="grid gap-x-6 gap-y-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_auto] md:items-start" data-price-row={r.id} data-price-edited={isEdited ? "true" : "false"}>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold text-ink-950">
            {r.label}
            {check && (
              <span className="rounded bg-thin-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-thin" data-price-check>
                Please check
              </span>
            )}
            {isEdited && (
              <span className="rounded bg-good-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-good" data-price-yours>
                Your price
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-ink-700">{r.what}</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-500" data-price-source>
            <span className="font-semibold text-ink-700" data-price-confidence={r.confidence}>{CONFIDENCE_WORDS[r.confidence]}.</span> {r.source}
            {isEdited && was ? ` The researched value was ${usd(was.price)}.` : ""}
            {r.commonBefore ? ` A house built before ${r.commonBefore} is told this job is common for its age: RenoFlip's own rule of thumb, not a sourced one.` : ""}
          </p>
        </div>
        <dl className="min-w-0 text-sm">
          <div className="flex items-baseline justify-between gap-3 md:block">
            <dt className="text-xs text-ink-500 md:hidden">Price</dt>
            <dd>
              <span className="tabular text-lg font-bold text-ink-950" data-price-value>{usd(r.price)}</span> <span className="text-xs text-ink-500">{per(r)}</span>
            </dd>
          </div>
          <div className="mt-0.5 text-xs text-ink-700">
            Typical <span className="tabular" data-price-range>{usd(r.low)}–{usd(r.high)}</span> · labor <span className="tabular" data-price-labor>{pct(r.labor)}</span>
          </div>
          {list.factor !== 1 && <div className="mt-0.5 text-xs text-ink-500">Used as {usd(Math.round(r.price * list.factor * 100) / 100)} with the region factor</div>}
        </dl>
        <div className="flex flex-wrap gap-2 md:justify-end">
          {!readOnly && !open && (
            <button
              type="button"
              className="btn-secondary text-sm"
              disabled={busy}
              onClick={() => {
                close();
                setDone(null);
                setDraft({ id: r.id, price: String(r.price), low: String(r.low), high: String(r.high), labor: String(Math.round(r.labor * 100)) });
              }}
              data-price-edit
            >
              Edit
            </button>
          )}
          {!readOnly && isEdited && !open && resetting !== r.id && (
            <button
              type="button"
              className="btn-secondary text-sm"
              disabled={busy}
              onClick={() => {
                close();
                setDone(null);
                setResetting(r.id);
              }}
              data-price-reset
            >
              Reset to the researched value
            </button>
          )}
        </div>

        {open && draft && next && (
          <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4 md:col-span-3" data-price-form>
            {step === "edit" ? (
              <>
                <div className="grid gap-3 sm:grid-cols-4">
                  {(
                    [
                      ["price", `Price, ${per(r)}`, "$"],
                      ["low", "Typical range, low", "$"],
                      ["high", "Typical range, high", "$"],
                      ["labor", "Labor share", "%"],
                    ] as const
                  ).map(([k, label, unit]) => (
                    <label key={k} className="block min-w-0 text-xs font-semibold text-ink-700">
                      {label}
                      <span className="mt-1 flex items-center rounded-[10px] border border-[#dde0dc] bg-white">
                        {unit === "$" && <span className="pl-3 text-sm text-ink-500">$</span>}
                        <input inputMode="decimal" className="w-full min-w-0 bg-transparent px-3 py-2 text-[15px] font-semibold text-ink-900 tabular" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} data-price-input={k} />
                        {unit === "%" && <span className="pr-3 text-sm text-ink-500">%</span>}
                      </span>
                    </label>
                  ))}
                </div>
                {!next.error && farFromResearched(r, next.row.price) && (
                  <div className="mt-3 rounded-lg bg-thin-soft px-3 py-2 text-sm text-thin" data-price-far>
                    <p className="font-semibold">{farFromResearched(r, next.row.price)}</p>
                    <label className="mt-1 flex cursor-pointer items-center gap-2 font-semibold">
                      <input type="checkbox" className="h-4 w-4 accent-[#141820]" checked={meanIt} onChange={(e) => setMeanIt(e.target.checked)} data-price-mean-it />
                      I mean it
                    </label>
                  </div>
                )}
                {next.error ? (
                  <p className="mt-3 text-sm font-semibold text-bad" role="alert" data-price-error>{next.error}</p>
                ) : same(next.row, r) ? (
                  <p className="mt-3 text-sm text-ink-500">Nothing is changed yet.</p>
                ) : (
                  <p className="mt-3 text-sm text-ink-700" data-price-effect>
                    On the reference house: {movedWords() || "no change (this job is not in its plan)"}.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary text-sm" disabled={!!next.error || same(next.row, r) || (!!farFromResearched(r, next.row.price) && !meanIt)} onClick={() => setStep("confirm")} data-price-review>
                    Review the change
                  </button>
                  <button type="button" className="btn-secondary text-sm" onClick={close} data-price-cancel>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-ink-950" data-price-confirm>
                  {r.label} goes from {usd(r.price)} to {usd(next.row.price)} {per(r)}{withFactor} for new analyses.
                </p>
                <p className="mt-1 text-sm text-ink-700">
                  {r.low !== next.row.low || r.high !== next.row.high ? `Its typical range goes from ${usd(r.low)}–${usd(r.high)} to ${usd(next.row.low)}–${usd(next.row.high)}. ` : ""}
                  {Math.abs(r.labor - next.row.labor) > 1e-9 ? `Its labor share goes from ${pct(r.labor)} to ${pct(next.row.labor)}. ` : ""}
                  On the reference house: {movedWords() || "no change (this job is not in its plan)"}. Saved deals keep the prices they were analysed with.
                </p>
                {error && <p className="mt-2 text-sm font-semibold text-bad" role="alert" data-price-error>{error}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => run(`${r.label} is now ${usd(next.row.price)} ${per(r)}.`, () => savePrice(r.id, { price: next.row.price, low: next.row.low, high: next.row.high, labor: next.row.labor }, meanIt))} data-price-save>
                    {busy ? "Saving…" : "Save this price"}
                  </button>
                  <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => setStep("edit")}>
                    Back
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {resetting === r.id && was && (
          <div className="rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4 md:col-span-3" data-price-reset-confirm>
            <p className="text-sm font-semibold text-ink-950">
              {r.label} goes back to the researched value: {usd(r.price)} → {usd(was.price)} {per(r)} for new analyses.
            </p>
            <p className="mt-1 text-sm text-ink-700">On the reference house: {movedWords() || "no change (this job is not in its plan)"}. Saved deals keep the prices they were analysed with.</p>
            {error && <p className="mt-2 text-sm font-semibold text-bad" role="alert" data-price-error>{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => run(`${r.label} is back to the researched value, ${usd(was.price)}.`, () => resetPrice(r.id))} data-price-reset-save>
                {busy ? "Saving…" : "Reset it"}
              </button>
              <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={close}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </li>
    );
  };

  const shown = (rows: PriceRow[]) => (onlyCheck ? rows.filter((r) => r.confidence !== "good" && !edited.has(r.id)) : rows);
  const f = factor === null ? NaN : read(factor);
  const factorOk = f >= FACTOR_BOUNDS.min && f <= FACTOR_BOUNDS.max;

  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-price-preview>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-bold tracking-tight text-ink-950">What the list gives for a typical house</h2>
          <p className="text-xs text-ink-500" data-price-updated>
            {list.version === 0 ? `The researched values, as they shipped (${updated}).` : `Last changed ${updated} · change ${list.version}.`}
          </p>
        </div>
        <p className="mt-1 max-w-4xl text-xs leading-relaxed text-ink-500">{REFERENCE_WORDS} Renovation only, before the reserve. Market-ready is the analysis&apos; own pick when its comparable sales say $700,000 renovated.</p>
        <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-ink-200 bg-ink-200 lg:grid-cols-6">
          {PREVIEW_LABELS.map(([k, label, words]) => (
            <div key={k} className="min-w-0 bg-[#f6f7f3] px-4 py-4" data-preview={k}>
              <p className="text-xs font-semibold text-ink-700">{label}</p>
              <p className="tabular mt-1 text-[22px] font-bold tracking-[-0.03em] text-ink-950" data-preview-value>{whole(now[k])}</p>
              {moved(k) && after ? (
                <p className={`tabular text-xs font-semibold ${after[k] > now[k] ? "text-thin" : "text-good"}`} data-preview-after>
                  → {whole(after[k])} ({after[k] > now[k] ? "+" : "−"}
                  {whole(Math.abs(after[k] - now[k]))})
                </p>
              ) : (
                <p className="text-[11px] leading-snug text-ink-500">{k === "light" || k === "medium" || k === "heavy" ? `${whole(now[k] / 1_800)} a sq ft` : words}</p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-ink-500">
          Light, medium and heavy are what Quick numbers and Find deals use when nobody has read the photos. Light: {PREVIEW_LABELS[3][2]}. Medium: {PREVIEW_LABELS[4][2]}. Heavy: {PREVIEW_LABELS[5][2]}.
        </p>
      </section>

      {done && (
        <p className="rounded-lg border border-[#cfe3c4] bg-good-soft px-4 py-3 text-sm font-semibold text-good" role="status" data-price-done>
          Saved. {done} New analyses use it from the next minute.
        </p>
      )}

      <section className="flex flex-wrap items-center justify-between gap-3" aria-label="What to look at">
        <p className="text-sm text-ink-700" data-price-to-check>
          {toCheck === 0 ? "Every rough price and every guess has been corrected." : `${toCheck} of ${list.rows.length} prices are rough or a guess and not yet corrected.`}
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink-900">
          <input type="checkbox" className="h-4 w-4 accent-[#141820]" checked={onlyCheck} onChange={(e) => setOnlyCheck(e.target.checked)} data-price-only-check />
          Show only the ones to check
        </label>
      </section>

      {GROUPS.map(([key, title]) => {
        const rows = shown(list.rows.filter((r) => r.kind === "line" && r.key === key));
        if (rows.length === 0) return null;
        return (
          <section key={key} className="overflow-hidden rounded-[14px] border border-ink-200 bg-white" data-price-group={key}>
            <h2 className="border-b border-ink-200 bg-[#f6f7f3] px-4 py-3 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-700 sm:px-5">{title}</h2>
            <ul className="divide-y divide-ink-100">{rows.map(renderRow)}</ul>
          </section>
        );
      })}

      {shown(list.rows.filter((r) => r.kind === "addon")).length > 0 && (
        <section className="overflow-hidden rounded-[14px] border border-ink-200 bg-white" data-price-group="addons">
          <h2 className="border-b border-ink-200 bg-[#f6f7f3] px-4 py-3 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-700 sm:px-5">Jobs photos cannot show · optional, added by the person</h2>
          <p className="border-b border-ink-100 px-4 py-2 text-xs text-ink-500 sm:px-5">None of these is ever in a budget unless the person ticks it. A house built before the year a job names is told the job is common for its age, nothing more.</p>
          <ul className="divide-y divide-ink-100">{shown(list.rows.filter((r) => r.kind === "addon")).map(renderRow)}</ul>
        </section>
      )}

      <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-factor>
        <h2 className="text-[17px] font-bold tracking-tight text-ink-950">Region factor</h2>
        <p className="mt-1 max-w-3xl text-sm text-ink-700">
          Every price is multiplied by this before it is used. Leave it at 1 for Seattle–Tacoma. It is now <strong className="tabular" data-factor-value>× {list.factor.toFixed(2)}</strong>. A result for a house outside ZIP codes 980–984 says the prices are Seattle–Tacoma&apos;s and to adjust them; no price for another area is made up.
        </p>
        {!readOnly && factor === null && (
          <button type="button" className="btn-secondary mt-3 text-sm" disabled={busy} onClick={() => { close(); setDone(null); setFactor(String(list.factor)); }} data-factor-edit>
            Change the factor
          </button>
        )}
        {factor !== null && (
          <div className="mt-3 rounded-[12px] border border-ink-200 bg-[#f7f8f6] p-4">
            {factorStep === "edit" ? (
              <>
                <label className="block w-40 text-xs font-semibold text-ink-700">
                  Factor ({FACTOR_BOUNDS.min} to {FACTOR_BOUNDS.max})
                  <input inputMode="decimal" className="mt-1 w-full rounded-[10px] border border-[#dde0dc] bg-white px-3 py-2 text-[15px] font-semibold text-ink-900 tabular" value={factor} onChange={(e) => setFactor(e.target.value)} data-factor-input />
                </label>
                {!factorOk && <p className="mt-2 text-sm font-semibold text-bad" role="alert">The factor must be a number between {FACTOR_BOUNDS.min} and {FACTOR_BOUNDS.max}.</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary text-sm" disabled={!factorOk || f === list.factor} onClick={() => setFactorStep("confirm")} data-factor-review>
                    Review the change
                  </button>
                  <button type="button" className="btn-secondary text-sm" onClick={close}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-ink-950" data-factor-confirm>
                  Every price is multiplied by {f.toFixed(2)} instead of {list.factor.toFixed(2)} for new analyses.
                </p>
                <p className="mt-1 text-sm text-ink-700">On the reference house: {movedWords() || "no change"}. Saved deals keep the prices they were analysed with.</p>
                {error && <p className="mt-2 text-sm font-semibold text-bad" role="alert">{error}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => run(`The region factor is now × ${f.toFixed(2)}.`, () => saveRegionFactor(f))} data-factor-save>
                    {busy ? "Saving…" : "Save the factor"}
                  </button>
                  <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => setFactorStep("edit")}>
                    Back
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-price-history>
        <h2 className="text-[17px] font-bold tracking-tight text-ink-950">History</h2>
        {historyTotal > history.length && (
          <p className="text-xs text-ink-500" data-price-history-count>
            Showing the newest {history.length} of {historyTotal.toLocaleString("en-US")} changes.
          </p>
        )}
        {history.length === 0 ? (
          <p className="mt-1 text-sm text-ink-500">Nothing has been changed yet: the list is the researched values.</p>
        ) : (
          <ol className="mt-2 divide-y divide-ink-100 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2" data-history-row={h.rowId}>
                <span className="min-w-0 text-ink-900">
                  <span className="font-semibold">{h.what}</span>:{" "}
                  <span className="tabular">
                    {h.factor ? `× ${h.before.price.toFixed(2)} → × ${h.after.price.toFixed(2)}` : `${usd(h.before.price)} → ${usd(h.after.price)}`}
                  </span>
                  {h.kind === "reset" && !h.factor ? " (reset to the researched value)" : ""}
                  {!h.factor && (h.before.low !== h.after.low || h.before.high !== h.after.high) ? ` · range ${usd(h.before.low)}–${usd(h.before.high)} → ${usd(h.after.low)}–${usd(h.after.high)}` : ""}
                  {!h.factor && Math.abs(h.before.labor - h.after.labor) > 1e-9 ? ` · labor ${pct(h.before.labor)} → ${pct(h.after.labor)}` : ""}
                </span>
                <span className="shrink-0 text-xs text-ink-500">
                  {h.who} · {h.when}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
