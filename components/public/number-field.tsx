"use client";

import { useId, useState } from "react";

/*
 * A number a visitor types on a public tool (the flip calculator, the renovation estimator): dollars, a count or a
 * percentage. The page only ever works with a number the field shows:
 *   - while typing, the page takes the number only when what stands in the field IS a number inside the field's own
 *     bounds. Half-typed ("18" on the way to "1,800") or out of bounds ("150" in a rate), it changes nothing, and a
 *     line under the field says what is allowed;
 *   - on leaving the field, a number out of bounds is brought to the nearest bound, the page takes that, and the
 *     field's text is written again from it; what is not a number goes back to the last good one.
 *
 * `kind`: "money" (whole dollars, shown with commas), "count" (a whole number) or "percent" (the page holds a share,
 * 0.105; the field shows 10.5). The "$" and "%" beside the field are for the eye; the unit is in the field's name for
 * a screen reader.
 */

type Kind = "money" | "count" | "percent";

const shown = (kind: Kind, value: number): string => {
  if (kind === "percent") return String(+(value * 100).toFixed(3));
  return Math.round(value).toLocaleString("en-US");
};
/** A bound as the line under the field says it: "$50,000,000", "36", "40%". */
const bound = (kind: Kind, value: number): string => (kind === "percent" ? `${+(value * 100).toFixed(2)}%` : `${kind === "money" ? "$" : ""}${Math.round(value).toLocaleString("en-US")}`);
const UNIT: Record<Kind, string> = { money: ", in dollars", count: "", percent: ", in percent" };

/** The number a text stands for, or null: digits with commas, spaces and a leading "$" or trailing "%" allowed. */
export function parseTyped(kind: Kind, text: string): number | null {
  const t = text.replace(/[\s,$%]/g, "");
  if (!/^\d{1,12}(\.\d{0,4})?$/.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return kind === "percent" ? n / 100 : Math.round(n);
}

export function NumberField({ label, hint, kind, value, min, max, onChange, hook }: { label: string; hint?: string; kind: Kind; value: number; min: number; max: number; onChange: (n: number) => void; hook: string }) {
  const id = useId();
  const [text, setText] = useState(() => shown(kind, value));
  // What is wrong with what is typed: not a number, or a number the field does not take. Null: it is the number in force.
  const [problem, setProblem] = useState<"number" | "bounds" | null>(null);
  const inside = (n: number) => n >= min && n <= max;
  const held = (n: number) => Math.min(max, Math.max(min, n));
  const describedBy = [hint ? `${id}-hint` : null, problem ? `${id}-problem` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[13px] font-semibold text-[#f3f3ed]">
        {label}
        <span className="sr-only">{UNIT[kind]}</span>
      </label>
      <div className={`mt-1.5 flex min-h-11 items-center rounded-[8px] border bg-[#121914] px-3 focus-within:border-[#ff8055] ${problem ? "border-[#ff9c8a]" : "border-[#3a443b]"}`}>
        {kind === "money" && (
          <span className="mr-1 text-sm text-[#8f988f]" aria-hidden>
            $
          </span>
        )}
        <input
          id={id}
          type="text"
          inputMode={kind === "percent" ? "decimal" : "numeric"}
          autoComplete="off"
          value={text}
          aria-invalid={problem !== null}
          aria-describedby={describedBy}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseTyped(kind, e.target.value);
            if (n === null) return setProblem("number");
            if (!inside(n)) return setProblem("bounds");
            setProblem(null);
            onChange(n);
          }}
          onBlur={() => {
            const n = parseTyped(kind, text);
            // A number out of bounds is brought to the nearest bound and taken; what is no number goes back to the last good one.
            const now = n === null ? value : held(n);
            if (n !== null && now !== value) onChange(now);
            setText(shown(kind, now));
            setProblem(null);
          }}
          className="tabular min-h-11 w-full min-w-0 bg-transparent py-2 text-[15px] font-semibold text-[#f3f3ed] outline-none"
          data-calc-field={hook}
        />
        {kind === "percent" && (
          <span className="ml-1 text-sm text-[#8f988f]" aria-hidden>
            %
          </span>
        )}
      </div>
      {problem && (
        <p id={`${id}-problem`} role="status" className="mt-1 text-xs leading-snug text-[#ff9c8a]" data-calc-problem={hook}>
          Enter a number from {bound(kind, min)} to {bound(kind, max)}. Nothing has changed yet.
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs leading-snug text-[#8f988f]">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Two or three choices, one of them on: "With a loan / All cash". */
export function Choice<T extends string>({ label, options, value, onChange, hook }: { label: string; options: { id: T; label: string }[]; value: T; onChange: (id: T) => void; hook: string }) {
  return (
    <div className="min-w-0" role="group" aria-label={label}>
      <p className="text-[13px] font-semibold text-[#f3f3ed]">{label}</p>
      <div className="mt-1.5 grid gap-1 rounded-[10px] border border-[#2f3a31] bg-[#121914] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <button key={o.id} type="button" aria-pressed={on} onClick={() => onChange(o.id)} className={`min-h-10 rounded-[8px] px-2 py-1 text-[13px] font-semibold leading-tight motion-safe:transition-colors ${on ? "bg-[#33473a] text-white" : "text-[#aeb7aa] hover:text-white"}`} data-calc-choice={`${hook}:${o.id}`}>
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
