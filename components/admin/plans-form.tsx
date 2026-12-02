"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Review, Saved } from "@/app/app/admin/plans/actions";
import { PlanCards } from "@/components/billing/plan-cards";
import { BOUNDS, SETTING_KEYS, getSetting, money, pricingWords, resolveSettings, validValue, type NumberKey, type PlanSettings, type SavedSettings, type SettingKey } from "@/lib/plans/settings";

const GROUPS: { title: string; note: string; keys: NumberKey[] }[] = [
  { title: "No plan", note: "Everyone without a paid plan: the free full analyses are once per account, for life (not a month); the pictures are counted over the calendar month.", keys: ["free.first", "free.pictures", "free.staging"] },
  { title: "Monthly plan", note: "Counted over each subscriber's billing cycle, no rollover. A quota change reaches every subscriber from now on. A new price is for new subscribers only: everyone already subscribed keeps the price they signed up at.", keys: ["plan.priceCents", "plan.analyses", "plan.zips", "plan.pictures", "plan.staging", "plan.lookups"] },
  { title: "Single listing analysis", note: "Bought once, used one per full analysis (after a plan's own are spent), good for 12 months.", keys: ["report.priceCents", "report.analyses"] },
  { title: "ZIP-code search", note: "One ZIP code in Find deals, open for 7 days: its price for the next one bought, and how many of its homes may be checked closer. The first ZIP code is free, once per account; the monthly plan includes some each billing cycle.", keys: ["zip.priceCents", "zip.checks"] },
  { title: "Everyone together, per day", note: "What bounds one day's bill, whatever the number of accounts. Past it, that thing closes for everyone until the next day (UTC).", keys: ["daily.analyses", "daily.pictures"] },
];
const NUMBER_KEYS = SETTING_KEYS.filter((k): k is NumberKey => k !== "selling");
const SHORT: Record<NumberKey, string> = {
  "free.first": "Free full analyses, once per account",
  "free.pictures": "Renovation pictures a month",
  "free.staging": "Staged pictures a month",
  "plan.priceCents": "Price a month",
  "plan.analyses": "Full analyses each billing cycle",
  "plan.pictures": "Renovation pictures each billing cycle",
  "plan.staging": "Staged pictures each billing cycle",
  "plan.zips": "ZIP codes included each billing cycle",
  "plan.lookups": "Sold-price lookups a subscriber may use in 31 days",
  "report.priceCents": "Price",
  "report.analyses": "Full analyses it gives",
  "zip.priceCents": "Price of one ZIP code (7 days)",
  "zip.checks": "Homes that may be checked in an open ZIP code",
  "daily.analyses": "Full analyses a day",
  "daily.pictures": "AI pictures a day",
};

/** What is typed, as the value the key holds: dollars become whole cents. Null: not a number this can read. */
function typed(key: NumberKey, text: string): number | null {
  const t = text.trim().replace(/^\$/, "").replace(/,/g, "");
  if (t === "") return null;
  if (BOUNDS[key].unit === "cents") return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
  return /^\d+$/.test(t) ? Number(t) : null;
}
const shown = (key: NumberKey, value: number) => (BOUNDS[key].unit === "cents" ? (value / 100).toFixed(value % 100 === 0 ? 0 : 2) : String(value));

/**
 * Admin → Plans & limits: every number in one form, a preview of what the pricing will say, and a confirm step that
 * states in words what each change does before anything is saved (the server checks and words it: plans/actions.ts).
 */
export function PlansForm({ settings, savedKeys, pictures, finder = true, review, save }: { settings: PlanSettings; savedKeys: SettingKey[]; pictures: boolean; /** Find deals runs here (real sold prices are connected): the pricing page names the plan's ZIP codes only then. */ finder?: boolean; review: (changes: unknown) => Promise<Review>; save: (changes: unknown) => Promise<Saved> }) {
  const router = useRouter();
  const [text, setText] = useState<Record<NumberKey, string>>(() => Object.fromEntries(NUMBER_KEYS.map((k) => [k, shown(k, getSetting(settings, k) as number)])) as Record<NumberKey, string>);
  const [confirm, setConfirm] = useState<{ effects: { key: SettingKey; words: string }[]; changes: Record<string, number> } | null>(null);
  const [problems, setProblems] = useState<{ key: SettingKey; message: string }[]>([]);
  const [saved, setSaved] = useState<number | null>(null);
  const [pending, start] = useTransition();

  /** Only what differs from what is in force, and only values this can read. */
  const { changes, unreadable } = useMemo(() => {
    const changes: Record<string, number> = {};
    const unreadable: NumberKey[] = [];
    for (const key of NUMBER_KEYS) {
      const value = typed(key, text[key]);
      if (value === null) unreadable.push(key);
      else if (value !== getSetting(settings, key)) changes[key] = value;
    }
    return { changes, unreadable };
  }, [text, settings]);
  /** The pricing as it would read with what is typed (values out of bounds are left as they are in force). */
  const preview = useMemo(() => {
    const valid: SavedSettings = {};
    for (const key of NUMBER_KEYS) {
      const value = typed(key, text[key]);
      valid[key] = value !== null && validValue(key, value) ? value : (getSetting(settings, key) as number);
    }
    return resolveSettings(valid, {});
  }, [text, settings]);
  const words = pricingWords(preview, pictures, finder);
  const dirty = Object.keys(changes).length > 0;
  const problemOf = (key: SettingKey) => problems.find((p) => p.key === key)?.message;

  return (
    <div className="flex min-w-0 flex-col gap-6" data-plans-form>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="card flex min-w-0 flex-col gap-4 p-5 sm:p-6" data-plan-group={g.title}>
            <legend className="float-left text-[16px] font-bold tracking-tight text-ink-900">{g.title}</legend>
            <p className="clear-both text-xs leading-relaxed text-ink-500">{g.note}</p>
            {g.keys.map((key) => {
              const b = BOUNDS[key];
              const bad = unreadable.includes(key) || problemOf(key);
              return (
                <div key={key} className="min-w-0">
                  <label htmlFor={`plan-${key}`} className="label">
                    {SHORT[key]}
                    {!savedKeys.includes(key) && <span className="ml-2 font-normal text-ink-500">(the default; not saved here yet)</span>}
                  </label>
                  <div className="flex items-center gap-2">
                    {b.unit === "cents" && <span className="text-sm text-ink-500">$</span>}
                    <input
                      id={`plan-${key}`}
                      name={key}
                      inputMode={b.unit === "cents" ? "decimal" : "numeric"}
                      className={`input max-w-[160px] ${bad ? "border-bad" : ""}`}
                      value={text[key]}
                      disabled={pending || confirm !== null}
                      aria-invalid={bad ? true : undefined}
                      aria-describedby={`plan-${key}-hint`}
                      onChange={(e) => {
                        setText((t) => ({ ...t, [key]: e.target.value }));
                        setProblems([]);
                        setSaved(null);
                      }}
                      data-plan-input={key}
                    />
                  </div>
                  <p id={`plan-${key}-hint`} className={`mt-1 text-xs ${bad ? "text-bad" : "text-ink-500"}`} data-plan-hint={key}>
                    {problemOf(key) ?? (b.unit === "cents" ? `${money(b.min)} to ${money(b.max)}.` : `A whole number, ${b.min} to ${b.max.toLocaleString("en-US")}.`)}
                  </p>
                </div>
              );
            })}
          </fieldset>
        ))}
      </div>

      <section className="flex min-w-0 flex-col gap-3" data-plans-preview>
        <h2 className="text-[16px] font-bold tracking-tight text-ink-900">What the pricing page will say</h2>
        <p className="text-sm text-ink-700" data-preview-free>
          {words.free}{words.freePictures ? ` ${words.freePictures}.` : ""}
        </p>
        <PlanCards settings={preview} pictures={pictures} finder={finder} sale="soon" />
        <p className="text-xs text-ink-500">The cards say &quot;Coming soon&quot; here; whether the public page shows buy buttons instead is the Selling switch on Admin → Payments.</p>
      </section>

      {confirm === null ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            disabled={!dirty || unreadable.length > 0 || pending}
            data-plans-review
            onClick={() =>
              start(async () => {
                setSaved(null);
                const r = await review(changes).catch((): Review => ({ ok: false, problems: [{ key: "selling", message: "The changes could not be checked just now." }] }));
                if (!r.ok) setProblems(r.problems);
                else if (r.effects.length === 0) setProblems([{ key: "selling", message: "Nothing would change: these are the numbers already in force." }]);
                else setConfirm({ effects: r.effects, changes });
              })
            }
          >
            {pending ? "Checking…" : "Review changes"}
          </button>
          {!dirty && <span className="text-sm text-ink-500">Change a number to review it.</span>}
          {saved !== null && (
            <span className="text-sm font-semibold text-good" role="status" data-plans-saved>
              Saved: {saved} change{saved === 1 ? "" : "s"}. In force everywhere within a minute.
            </span>
          )}
        </div>
      ) : (
        <section className="rounded-[14px] border border-thin-line bg-thin-soft p-5 sm:p-6" data-plans-confirm>
          <h2 className="text-[16px] font-bold tracking-tight text-ink-950">Save these changes?</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-900">
            {confirm.effects.map((e) => (
              <li key={e.key} data-effect={e.key}>
                {e.words}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={pending}
              data-plans-save
              onClick={() =>
                start(async () => {
                  const r = await save(confirm.changes).catch((): Saved => ({ ok: false, problems: [{ key: "selling", message: "The changes could not be saved just now." }] }));
                  setConfirm(null);
                  if (!r.ok) setProblems(r.problems);
                  else {
                    setSaved(r.changed);
                    router.refresh();
                  }
                })
              }
            >
              {pending ? "Saving…" : "Yes, save them"}
            </button>
            <button type="button" className="btn-secondary" disabled={pending} onClick={() => setConfirm(null)} data-plans-back>
              Back
            </button>
          </div>
        </section>
      )}
      {problems.filter((p) => p.key === "selling" || !NUMBER_KEYS.includes(p.key as NumberKey)).map((p) => (
        <p key={p.message} className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm text-bad" role="alert" data-plans-problem>
          {p.message}
        </p>
      ))}
      {problems.filter((p) => p.key !== "selling").length > 0 && (
        <p className="rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-sm text-bad" role="alert" data-plans-problem>
          Nothing was saved: {problems.filter((p) => p.key !== "selling").map((p) => p.message).join(" ")}
        </p>
      )}
    </div>
  );
}
