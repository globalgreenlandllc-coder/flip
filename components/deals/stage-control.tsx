"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveDealStage } from "@/app/app/deals/actions";
import { FACT_FIELDS, PIPELINE, STAGE_INFO, type Facts, type Stage, type StageFacts } from "@/lib/deal-stages";
import { Icon } from "@/components/ui/icon";
import { STAGE_ICON, STAGE_TONE } from "./stage-look";

/** What a stage's form starts from: its own figures; Completed's with the price paid noted at Renovating when it has none. */
export function keptFor(stage: Stage, facts: StageFacts): Facts | undefined {
  if (stage !== "completed" || facts.renovating?.paid === undefined) return facts[stage];
  return { paid: facts.renovating.paid, ...facts.completed };
}

/**
 * The facts a stage may hold, as a small form (lib/deal-stages.ts FACT_FIELDS): every one optional. `onDone` gets what
 * was typed, or null to move without them ("Skip the details").
 */
export function StageFactsForm({ stage, kept, busy, error, submitLabel, onDone, onCancel, allowSkip = true }: { stage: Stage; kept?: Facts; busy: boolean; error: string | null; submitLabel: string; onDone: (facts: Record<string, string> | null) => void; onCancel: () => void; allowSkip?: boolean }) {
  const fields = FACT_FIELDS[stage];
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, kept?.[f.key] === undefined ? "" : String(kept[f.key])])));
  const id = useId();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(values);
      }}
      data-stage-form={stage}
    >
      {fields.length > 0 && (
        <>
          <p className="text-xs leading-relaxed text-ink-500">Optional: add what you know. You can change it later.</p>
          {fields.map((f) => (
            <label key={f.key} htmlFor={`${id}-${f.key}`} className="block">
              <span className="text-[12.5px] font-semibold text-ink-900">{f.label}</span>
              {f.kind === "money" ? (
                <span className="mt-1 flex items-center rounded-[8px] border border-ink-200 bg-white focus-within:border-ink-950">
                  <span className="pl-3 text-sm text-ink-500" aria-hidden>$</span>
                  <input
                    id={`${id}-${f.key}`}
                    inputMode="numeric"
                    autoComplete="off"
                    value={values[f.key] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    className="w-full bg-transparent px-2 py-2 text-sm outline-none"
                    placeholder="0"
                    data-stage-field={f.key}
                  />
                </span>
              ) : (
                <input
                  id={`${id}-${f.key}`}
                  type="date"
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  className="mt-1 w-full rounded-[8px] border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-ink-950"
                  data-stage-field={f.key}
                />
              )}
            </label>
          ))}
        </>
      )}
      {error && (
        <p className="rounded-[8px] border border-[#f0c9c4] bg-[#fdf1ef] px-3 py-2 text-xs leading-relaxed text-bad" role="alert" data-stage-error>
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className="inline-flex h-9 items-center rounded-[7px] bg-shell-900 px-3.5 text-sm font-bold text-white hover:bg-shell-800 disabled:opacity-60" data-stage-submit>
          {busy ? "Saving…" : submitLabel}
        </button>
        {fields.length > 0 && allowSkip && (
          <button type="button" disabled={busy} onClick={() => onDone(null)} className="inline-flex h-9 items-center rounded-[7px] border border-ink-200 bg-white px-3 text-sm font-semibold text-ink-900 hover:border-ink-400 disabled:opacity-60" data-stage-skip>
            Skip the details
          </button>
        )}
        <button type="button" disabled={busy} onClick={onCancel} className="inline-flex h-9 items-center px-2 text-sm font-semibold text-ink-500 hover:text-ink-950" data-stage-cancel>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Where a saved deal is, and the control to move it (the design's My deals stages, 2026-12-01): the stage as a button;
 * pressed, the stages to pick from, then that stage's optional facts. Moving never changes the analysis. `place`: on the
 * deal page (top right) or on a card in My deals (its foot).
 */
export function StageControl({ dealId, stage, facts, place = "page" }: { dealId: string; stage: Stage; facts: StageFacts; place?: "page" | "card" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const shut = () => {
      setOpen(false);
      setPicked(null);
      setError(null);
    };
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) shut();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") shut();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  function close() {
    setOpen(false);
    setPicked(null);
    setError(null);
  }

  function move(to: Stage, typed: Record<string, string> | null) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await moveDealStage(dealId, stage, to, typed ?? undefined);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setSaid(to === stage ? `${STAGE_INFO[to].label}: details saved` : `Moved to ${STAGE_INFO[to].label}`);
        close();
        router.refresh();
      } catch {
        setError("The deal could not be moved just now. Try again.");
      }
    });
  }

  function choose(to: Stage) {
    // A stage with nothing to ask is moved to at once; one with facts asks for them first (all optional).
    if (FACT_FIELDS[to].length === 0) {
      if (to !== stage) move(to, null);
      else close();
      return;
    }
    setPicked(to);
    setError(null);
  }

  const card = place === "card";
  return (
    <div ref={box} className={`relative ${card ? "" : "print:hidden"}`} data-stage-control={stage}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={`inline-flex items-center gap-2 rounded-[8px] border font-semibold transition-colors ${card ? "h-8 px-2.5 text-[12.5px]" : "h-10 px-3.5 text-sm"} ${STAGE_TONE[stage]} hover:border-ink-400`}
        data-stage-button
      >
        <Icon name={STAGE_ICON[stage]} className="h-4 w-4" />
        <span>
          <span className="sr-only">Stage: </span>
          {STAGE_INFO[stage].label}
        </span>
        <Icon name="chevron-down" className="h-3.5 w-3.5 opacity-70" />
      </button>
      <span className="sr-only" aria-live="polite" data-stage-said>
        {said ?? ""}
      </span>
      {open && (
        <div
          role="dialog"
          aria-label="Move this deal"
          className={`absolute z-40 mt-2 w-[min(22rem,calc(100vw-2.5rem))] rounded-[12px] border border-ink-200 bg-white p-4 text-left shadow-[0_18px_40px_#10182022] ${card ? "right-0" : "left-0 sm:left-auto sm:right-0"}`}
          data-stage-panel
        >
          {picked === null ? (
            <>
              <p className="text-[13px] font-bold text-ink-950">Move this deal</p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-500">Your own record of where it stands. It sends nothing and changes none of its numbers.</p>
              <ol className="mt-3 space-y-1">
                {PIPELINE.map((s, i) => (
                  <li key={s}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => choose(s)}
                      className={`flex w-full items-start gap-3 rounded-[8px] px-2.5 py-2 text-left transition-colors ${s === stage ? "bg-[#eef3ef]" : "hover:bg-[#f4f6f3]"}`}
                      aria-current={s === stage ? "step" : undefined}
                      data-stage-pick={s}
                    >
                      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${s === stage ? "bg-shell-900 text-white" : "bg-[#eceee9] text-ink-700"}`}>{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink-950">
                          {STAGE_INFO[s].label}
                          {s === stage && <span className="ml-1.5 text-xs font-medium text-ink-500">now</span>}
                        </span>
                        <span className="block text-xs leading-snug text-ink-500">{STAGE_INFO[s].what}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
              <div className="mt-2 border-t border-ink-200 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choose(stage === "passed" ? "saved" : "passed")}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-sm font-semibold text-ink-700 hover:bg-[#f4f6f3]"
                  data-stage-pick={stage === "passed" ? "saved" : "passed"}
                >
                  <Icon name={stage === "passed" ? "refresh" : "close"} className="h-4 w-4" />
                  {stage === "passed" ? "Bring it back to Saved deals" : "Pass on this deal (keep it, out of the pipeline)"}
                </button>
              </div>
              {error && (
                <p className="mt-2 rounded-[8px] border border-[#f0c9c4] bg-[#fdf1ef] px-3 py-2 text-xs leading-relaxed text-bad" role="alert" data-stage-error>
                  {error}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="flex items-center gap-2 text-[13px] font-bold text-ink-950">
                <Icon name={STAGE_ICON[picked]} className="h-4 w-4" />
                {picked === stage ? `${STAGE_INFO[picked].label}: the details` : `Move to ${STAGE_INFO[picked].label}`}
              </p>
              <div className="mt-3">
                <StageFactsForm
                  stage={picked}
                  kept={keptFor(picked, facts)}
                  busy={busy}
                  error={error}
                  submitLabel={picked === stage ? "Save the details" : "Move"}
                  allowSkip={picked !== stage}
                  onDone={(typed) => move(picked, typed)}
                  onCancel={() => {
                    setPicked(null);
                    setError(null);
                  }}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
