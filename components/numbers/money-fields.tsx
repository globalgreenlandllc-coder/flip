"use client";

import { useState } from "react";
import type { MoneyTerms } from "@/lib/engine/money";
import { TYPICAL_MONEY } from "@/lib/engine/money";
import { STATE_CODES, StateName, stateName } from "@/lib/engine/states";
import { PAY_WORDS, moneyAt, moneyWords, typicalAt, withMoneyAt, type MoneyField, type MoneyGroup } from "@/lib/numbers/fields";

/** What a field shows: dollars with commas; a percentage as used, to the field's decimals at most (10.5, not 11). */
function fieldText(field: MoneyField, value: number): string {
  if (field.unit === "pct") return String(Number((value * 100).toFixed(Math.max(2, field.digits ?? 1))));
  if (field.unit === "count" || field.unit === "months") return String(Math.round(value));
  return Math.round(value).toLocaleString("en-US");
}

/** What a typed field reads as, in the document's own units, or null when it does not read as a number. */
function readTyped(field: MoneyField, text: string): number | null {
  const n = Number(text.replace(/[$,%\s]/g, ""));
  if (text.trim() === "" || !Number.isFinite(n)) return null;
  return field.unit === "pct" ? n / 100 : n;
}

const held = (field: MoneyField, v: number) => {
  const inRange = Math.min(field.max, Math.max(field.min, v));
  return field.unit === "count" || field.unit === "months" ? Math.round(inRange) : inRange;
};

/**
 * One number of "My numbers": typed freely, taken when it reads as a number, held to the field's range (a note says
 * the number used whenever that is not what the field shows). A field that may be left empty says what is used then.
 * `mark`: a few words beside the label ("typical", "from My numbers", "changed for this deal"). `id`: the input's own
 * id, where a screen had one for this number before (Deal Studio's target, rate, points and reserve).
 */
export function MoneyInput({ field, value, onChange, idPrefix, mark, compact = false, id: ownId, placeholder }: { field: MoneyField; value: number | null; onChange: (v: number | null) => void; idPrefix: string; mark?: string; compact?: boolean; id?: string; /** Shown in the empty field in place of "typical" (the listing's own dues, say). */ placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = ownId ?? `${idPrefix}-${field.path.replace(".", "-")}`;
  const prefix = field.unit === "usd" || field.unit === "usdMonth" ? "$" : "";
  const suffix = field.unit === "pct" ? "%" : field.unit === "usdMonth" ? "/mo" : field.unit === "months" ? "mo" : "";
  const used = value === null ? "" : fieldText(field, value);
  const typed = draft === null ? null : readTyped(field, draft);
  const emptied = draft !== null && draft.trim() === "";
  const differs = draft !== null && !emptied && (typed === null || value === null || Math.abs(typed - value) > 1e-9);
  const typical = typicalAt(field.path);
  return (
    <div className="min-w-0" data-money-field={field.path}>
      <label className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs font-semibold text-ink-700" htmlFor={id}>
        <span>{field.label}</span>
        {mark && (
          <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-500" data-money-mark>
            {mark}
          </span>
        )}
      </label>
      <div className="studio-field flex items-center rounded-[10px] border border-[#dde0dc] bg-white">
        {prefix && <span className="pl-3 text-sm text-ink-500">{prefix}</span>}
        <input
          id={id}
          inputMode="decimal"
          aria-describedby={`${id}-help`}
          className="w-full min-w-0 bg-transparent px-3 py-2 text-[15px] font-semibold text-ink-900 tabular"
          value={draft ?? used}
          placeholder={placeholder ?? (field.auto ? "typical" : undefined)}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value.trim() === "") {
              // Emptied: the typical value for the house, where the field allows that; otherwise the number stays.
              if (field.auto) onChange(null);
              return;
            }
            const n = readTyped(field, e.target.value);
            if (n !== null) onChange(held(field, n));
          }}
        />
        {suffix && <span className="pr-3 text-sm text-ink-500">{suffix}</span>}
      </div>
      {differs ? (
        <p className="mt-1 text-[11px] font-semibold text-thin" data-field-used>
          {typed === null ? "Not read as a number: using" : "Using"} {value === null ? "the typical value" : moneyWords(field, value)}
        </p>
      ) : null}
      <p id={`${id}-help`} className="mt-1 text-[11px] leading-snug text-ink-500">
        {value === null && field.auto ? <span data-money-auto>{field.auto}. </span> : null}
        {!compact && field.help}
        {!compact && typical !== null && value !== null && Math.abs(typical - value) > 1e-9 ? (
          <>
            {" "}
            <button type="button" className="font-semibold text-ink-700 underline underline-offset-2" onClick={() => (setDraft(null), onChange(typical))} data-money-typical>
              {field.guess ? "Starting guess" : "Typical"}: {moneyWords(field, typical)}
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** How the flip is paid for: four choices, one sentence each. */
export function PayChoice({ value, onChange, name }: { value: MoneyTerms["pay"]; onChange: (pay: MoneyTerms["pay"]) => void; name: string }) {
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2" data-money-pay>
      <legend className="sr-only">How you pay for a flip</legend>
      {(Object.keys(PAY_WORDS) as MoneyTerms["pay"][]).map((kind) => (
        <label key={kind} className={`flex cursor-pointer gap-3 rounded-[12px] border px-4 py-3 ${value === kind ? "border-ink-950 bg-[#f4f7f3]" : "border-ink-200 bg-white hover:border-ink-500"}`}>
          <input type="radio" name={name} className="mt-1 accent-[#e8572c]" checked={value === kind} onChange={() => onChange(kind)} value={kind} />
          <span>
            <span className="block text-sm font-bold text-ink-900">{PAY_WORDS[kind].label}</span>
            <span className="block text-xs leading-snug text-ink-500">{PAY_WORDS[kind].about}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** How the lender charges interest, with the assumption the second way rests on said out loud. */
export function InterestChoice({ value, onChange, name }: { value: MoneyTerms["lender"]["interestOn"]; onChange: (v: MoneyTerms["lender"]["interestOn"]) => void; name: string }) {
  return (
    <fieldset className="space-y-2" data-money-interest>
      <legend className="mb-1.5 text-xs font-semibold text-ink-700">Interest is charged on</legend>
      <label className="flex cursor-pointer gap-2 text-sm text-ink-900">
        <input type="radio" name={name} className="mt-1 accent-[#e8572c]" checked={value === "whole"} onChange={() => onChange("whole")} value="whole" />
        <span>The whole loan from day one</span>
      </label>
      <label className="flex cursor-pointer gap-2 text-sm text-ink-900">
        <input type="radio" name={name} className="mt-1 accent-[#e8572c]" checked={value === "drawn"} onChange={() => onChange("drawn")} value="drawn" />
        <span>
          Only the money drawn
          <span className="block text-[11px] leading-snug text-ink-500">RenoFlip then takes the renovation money as drawn evenly across the months of work, and all of it out while the house sells. Your lender&apos;s own draw schedule will differ.</span>
        </span>
      </label>
    </fieldset>
  );
}

/**
 * Where the person usually flips, for a house that does not say where it is: Washington (its excise table and a local
 * rate), or another state, chosen from the list (RenoFlip has its tax on a sale, insurance, property tax and title
 * custom for each: lib/engine/states.ts). A document saved before 2026-12-01 with "Another state" has no state yet
 * (null) until one is chosen.
 */
export function StateChoice({ value, onChange, name }: { value: string | null; onChange: (state: string | null) => void; name: string }) {
  const wa = value === "WA";
  return (
    <fieldset className="space-y-2" data-money-state>
      <legend className="mb-1.5 text-xs font-semibold text-ink-700">Where you usually flip</legend>
      <label className="flex cursor-pointer gap-2 text-sm text-ink-900">
        <input type="radio" name={name} className="mt-1 accent-[#e8572c]" checked={wa} onChange={() => onChange("WA")} value="wa" />
        <span>
          Washington
          <span className="block text-[11px] leading-snug text-ink-500">The state excise tax is worked out from each sale price by the Department of Revenue&apos;s graduated table, plus your local rate.</span>
        </span>
      </label>
      <label className="flex cursor-pointer gap-2 text-sm text-ink-900">
        <input type="radio" name={name} className="mt-1 accent-[#e8572c]" checked={!wa} onChange={() => !wa || onChange(null)} value="other" />
        <span className="min-w-0">
          Another state
          <span className="block text-[11px] leading-snug text-ink-500">
            {wa
              ? "RenoFlip works out each state's tax on a sale, its typical insurance and property tax, and who pays the title policy."
              : value
                ? `RenoFlip works out ${stateName(value)}'s tax on the sale (and the buyer's part on a purchase, where there is one), its typical insurance and property tax, and who pays the owner's title policy. Rates from a secondary source say "est.".`
                : "Choose it below. Until you do, a house that does not say its state uses your own transfer tax rate, or none."}{" "}
            A house whose address says its state always gets that state&apos;s.
          </span>
        </span>
      </label>
      {!wa && (
        <div className="pl-6">
          <label htmlFor={`${name}-pick`} className="sr-only">
            Your state
          </label>
          <select id={`${name}-pick`} className="input max-w-xs py-2 text-sm" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} data-money-state-pick>
            <option value="">Choose a state…</option>
            {STATE_CODES.filter((c) => c !== "WA").map((c) => (
              <option key={c} value={c}>
                {StateName(c)}
              </option>
            ))}
          </select>
        </div>
      )}
    </fieldset>
  );
}

/**
 * Which of a group's fields apply to a way of paying and a state: no lender's terms for cash; Washington's local rate
 * in Washington, the person's own transfer tax rates (sale and purchase) everywhere else.
 */
export function fieldsShown(group: MoneyGroup, m: MoneyTerms, opts: { washington?: boolean; skip?: string[] } = {}): MoneyField[] {
  const washington = opts.washington ?? m.sell.washington;
  return group.fields.filter((f) => {
    if (opts.skip?.includes(f.path)) return false;
    if (f.path === "sell.localExcise") return washington;
    if (f.path === "sell.transferTax" || f.path === "buy.transferTax") return !washington;
    return true;
  });
}

/**
 * A group's fields as a grid. `base`: the numbers to compare with, for the mark beside each label (`same`: what an
 * untouched field is called, `changed`: what a touched one is). Without it a field equal to the typical value is
 * marked "typical".
 */
export function MoneyGroupFields({
  group,
  value,
  onChange,
  idPrefix,
  base,
  same,
  changed,
  washington,
  skip,
  compact,
  ids,
}: {
  group: MoneyGroup;
  value: MoneyTerms;
  onChange: (next: MoneyTerms) => void;
  idPrefix: string;
  base?: MoneyTerms;
  same?: string;
  changed?: string;
  washington?: boolean;
  skip?: string[];
  compact?: boolean;
  /** An input's own id by its path, where a screen had one for that number before. */
  ids?: Record<string, string>;
}) {
  const against = base ?? TYPICAL_MONEY;
  return (
    <div className={`grid gap-4 ${compact ? "grid-cols-2 md:grid-cols-4" : "sm:grid-cols-2"}`} data-money-group={group.id}>
      {fieldsShown(group, value, { washington, skip }).map((field) => {
        const v = moneyAt(value, field.path);
        const b = moneyAt(against, field.path);
        const equal = v === b || (v !== null && b !== null && Math.abs(v - b) < 1e-9);
        const mark = base ? (equal ? (same === "typical" && field.guess ? "starting guess" : same) : changed) : equal ? (field.guess ? "starting guess" : "typical") : undefined;
        return <MoneyInput key={field.path} field={field} value={v} onChange={(n) => onChange(withMoneyAt(value, field.path, n))} idPrefix={idPrefix} mark={mark} compact={compact} id={ids?.[field.path]} />;
      })}
    </div>
  );
}
