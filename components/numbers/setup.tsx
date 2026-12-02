"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TYPICAL_MONEY, hasLoan, moneySummary, monthsFor, sameMoney, scopeWeight, termsFromMoney, usualState, withPay, type MoneyTerms } from "@/lib/engine/money";
import { evaluateDeal, wholeOffer } from "@/lib/engine/deal";
import { RESEARCHED_LIST, rehabLaborFor } from "@/lib/engine/prices";
import { stateCostsFor } from "@/lib/engine/states";
import { MONEY_GROUPS, moneyAt, withMoneyAt, type MoneyGroup, type MoneyGroupId } from "@/lib/numbers/fields";
import { Icon } from "@/components/ui/icon";
import { InterestChoice, MoneyGroupFields, PayChoice, StateChoice } from "./money-fields";
import { MoneyLinesTable } from "./lines-table";

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

/** The example house every step is shown on. Made up, and said to be: it is there to show what each number does. */
const EXAMPLE = { price: 450_000, rehab: 62_000, resale: 690_000, sqft: 1_800 };
/** The share of the example's work that is labor: a medium repair of its size, from the researched price list. The crew moves that part only. */
const EXAMPLE_LABOR = rehabLaborFor(RESEARCHED_LIST, { sqft: EXAMPLE.sqft, baths: 2 }).dated;

/** The example worked out with the numbers on the screen, by the same engine as a real deal. */
function useExample(money: MoneyTerms) {
  return useMemo(() => {
    const rehab = EXAMPLE.rehab * (1 - money.crew * EXAMPLE_LABOR);
    const months = monthsFor(money, scopeWeight(EXAMPLE.rehab, EXAMPLE.sqft));
    // Today's date, so the excise table is the one a sale closing in so many months would meet. The example house is in
    // the state the person flips in, with that state's figures.
    const usual = usualState(money);
    const costs = stateCostsFor(usual, "mine");
    const house = { washington: money.sell.washington, ...(usual ? { state: usual } : {}), ...(costs ? { stateCosts: costs } : {}), asOf: new Date().toISOString().slice(0, 10) };
    return evaluateDeal(EXAMPLE.resale, { askingPrice: EXAMPLE.price, rehab, ...termsFromMoney(money, { months, house, from: "mine" }) });
  }, [money]);
}

/** A group's own fields back to the typical ones, the choices in it too. */
function typicalGroup(m: MoneyTerms, id: MoneyGroupId): MoneyTerms {
  let out = m;
  for (const f of MONEY_GROUPS.find((g) => g.id === id)!.fields) out = withMoneyAt(out, f.path, moneyAt(TYPICAL_MONEY, f.path));
  if (id === "pay") out = { ...out, pay: TYPICAL_MONEY.pay };
  if (id === "lender") out = { ...out, lender: { ...out.lender, interestOn: TYPICAL_MONEY.lender.interestOn } };
  // Where the person flips is not a typical number: it stays.
  return out;
}

/** What is wrong with the numbers as they stand, in words, or null. (Each field holds its own range; this is what only shows between fields.) */
function problemWith(m: MoneyTerms): string | null {
  if (m.months.sell >= Math.min(m.months.cosmetic, m.months.ready, m.months.heavy)) return "The months on the market must be fewer than the months of each kind of work.";
  return null;
}

function GroupBody({ group, money, set, idPrefix }: { group: MoneyGroup; money: MoneyTerms; set: (next: MoneyTerms) => void; idPrefix: string }) {
  return (
    <div className="space-y-5">
      {group.id === "pay" && <PayChoice name={`${idPrefix}-pay`} value={money.pay} onChange={(pay) => set(withPay(money, pay))} />}
      {group.id === "lender" && !hasLoan(money) ? (
        <p className="rounded-[12px] bg-[#f4f7f3] px-4 py-3 text-sm text-ink-700" data-no-lender>
          You pay {money.pay === "partner" ? "with a partner's cash" : "all cash"}, so a deal carries no interest, points or lender&apos;s fees. These terms are kept in case you use a lender later.
        </p>
      ) : null}
      {group.id === "sell" && <StateChoice name={`${idPrefix}-state`} value={usualState(money)} onChange={(state) => set({ ...money, sell: { ...money.sell, state, washington: state === "WA" } })} />}
      <MoneyGroupFields group={group} value={money} onChange={set} idPrefix={idPrefix} />
      {group.id === "lender" && <InterestChoice name={`${idPrefix}-interest`} value={money.lender.interestOn} onChange={(interestOn) => set({ ...money, lender: { ...money.lender, interestOn } })} />}
    </div>
  );
}

/** The example beside the fields: what the numbers on the screen come to on one made-up house. */
function Example({ money }: { money: MoneyTerms }) {
  const deal = useExample(money);
  const offer = wholeOffer(deal.maxAllowableOffer);
  return (
    <aside className="card p-5" data-numbers-example>
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-900">
        What your numbers come to
        <span className="rounded border border-ink-200 bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-500">Example</span>
      </p>
      <p className="mt-1 text-xs leading-snug text-ink-500">
        A made-up house: bought for {usd(EXAMPLE.price)}, {usd(deal.terms?.rehab ?? EXAMPLE.rehab)} of work plus your reserve, sold for {usd(EXAMPLE.resale)} after {deal.lines?.hold.months} months. Not a real listing.
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-ink-500">You would make</dt>
          <dd className={`tabular text-xl font-bold ${deal.profit >= (deal.targetProfit ?? 0) ? "text-good" : deal.profit > 0 ? "text-thin" : "text-bad"}`} data-example-profit>{usd(deal.profit)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">Most to offer for {usd(deal.targetProfit ?? 0)}</dt>
          <dd className="tabular text-xl font-bold text-ink-950" data-example-offer>{offer < 0 ? "None" : usd(offer)}</dd>
        </div>
      </dl>
      {deal.lines && (
        <div className="mt-4">
          <MoneyLinesTable lines={deal.lines} />
        </div>
      )}
    </aside>
  );
}

type SaveState = { status: "idle" } | { status: "saving" } | { status: "saved" } | { status: "error"; message: string };

/**
 * "My numbers": a short guided setup the first time (one group of questions a step, the typical value filled in for
 * each), and after that the same groups as an editor with a summary on top. Saved to the person's own row through
 * /api/v1/numbers; nothing here changes a saved deal.
 */
export function NumbersSetup({ initial, saved: wasSaved, guided }: { initial: MoneyTerms; saved: boolean; guided: boolean }) {
  const [money, setMoney] = useState<MoneyTerms>(initial);
  const [kept, setKept] = useState<MoneyTerms | null>(wasSaved ? initial : null);
  const [step, setStep] = useState<number | null>(guided ? 0 : null);
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const problem = problemWith(money);
  const dirty = !kept || !sameMoney(kept, money);

  async function send(next: MoneyTerms): Promise<boolean> {
    setSave({ status: "saving" });
    try {
      const res = await fetch("/api/v1/numbers", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ money: next }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; money?: MoneyTerms };
      if (!res.ok || !data.money) {
        setSave({ status: "error", message: data.error ?? "Your numbers could not be saved. Try again in a minute." });
        return false;
      }
      setKept(data.money);
      setMoney(data.money);
      setSave({ status: "saved" });
      return true;
    } catch {
      setSave({ status: "error", message: "Your numbers could not be saved: the connection dropped. Try again." });
      return false;
    }
  }

  async function backToTypical() {
    setSave({ status: "saving" });
    try {
      const res = await fetch("/api/v1/numbers", { method: "DELETE" });
      if (!res.ok) throw new Error("not removed");
      setKept(null);
      setMoney(TYPICAL_MONEY);
      setSave({ status: "idle" });
    } catch {
      setSave({ status: "error", message: "Your numbers could not be reset. Try again in a minute." });
    }
  }

  const note = (
    <p className="text-xs leading-relaxed text-ink-500" data-numbers-honesty>
      The values filled in are typical ones gathered from public pages: starting points, not quotes and not anyone&apos;s fee schedule. Your lender&apos;s term sheet and your escrow company&apos;s fee sheet always win, so put their numbers in. Everything RenoFlip works out from them is an estimate, not advice.
    </p>
  );

  // The guided setup: one group a step.
  if (step !== null) {
    const group = MONEY_GROUPS[step];
    const last = step === MONEY_GROUPS.length - 1;
    const next = async () => {
      if (!last) return setStep(step + 1);
      if (problem) return;
      if (await send(money)) setStep(null);
    };
    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" data-numbers-setup>
        <section className="card p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-500" data-numbers-step>
              Step {step + 1} of {MONEY_GROUPS.length}
            </p>
            <Link href="/app" className="text-xs font-semibold text-ink-500 underline underline-offset-2" data-numbers-skip>
              Skip for now
            </Link>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuemin={1} aria-valuemax={MONEY_GROUPS.length} aria-valuenow={step + 1} aria-label="Setup progress">
            <div className="h-full rounded-full bg-[#e8572c]" style={{ width: `${((step + 1) / MONEY_GROUPS.length) * 100}%` }} />
          </div>
          <h2 className="mt-5 text-xl font-bold tracking-tight text-ink-950" data-numbers-question>
            {group.question}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-500">{group.about}</p>
          <div className="mt-5">
            <GroupBody group={group} money={money} set={setMoney} idPrefix="setup" />
          </div>
          {last && problem && (
            <p className="mt-4 rounded-md bg-thin-soft px-3 py-2 text-xs font-semibold text-thin" role="alert" data-numbers-problem>
              {problem}
            </p>
          )}
          {save.status === "error" && (
            <p className="mt-4 rounded-md bg-bad-soft px-3 py-2 text-xs font-semibold text-bad" role="alert" data-numbers-error>
              {save.message}
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            {step > 0 && (
              <button type="button" className="btn-secondary text-sm" onClick={() => setStep(step - 1)} data-numbers-back>
                Back
              </button>
            )}
            <button type="button" className="btn-primary text-sm" onClick={next} disabled={save.status === "saving" || (last && !!problem)} data-numbers-next>
              {last ? (save.status === "saving" ? "Saving…" : "Save my numbers") : "Next"}
            </button>
            <button
              type="button"
              className="text-sm font-semibold text-ink-700 underline underline-offset-2"
              onClick={() => {
                const typical = typicalGroup(money, group.id);
                setMoney(typical);
                if (!last) setStep(step + 1);
              }}
              data-numbers-typical
            >
              Use typical numbers for now
            </button>
          </div>
          <div className="mt-6 border-t border-ink-200 pt-4">{note}</div>
        </section>
        <Example money={money} />
      </div>
    );
  }

  // The editor: the summary, then every group.
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" data-numbers-editor>
      <div className="space-y-5">
        <section className="card p-5 sm:p-6" data-numbers-summary>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-500">{kept ? "Your numbers" : "Typical numbers, not yours yet"}</p>
              <p className="mt-1.5 text-[15px] font-semibold leading-relaxed text-ink-950" data-numbers-summary-line>
                {moneySummary(kept ?? money).join(" · ")}
              </p>
              <p className="mt-1 text-xs text-ink-500">
                {kept ? "Every new analysis, Quick numbers and Find deals uses them. A saved deal keeps the numbers it was worked out with until you work it again." : "New analyses use the typical numbers until you save your own."}
              </p>
            </div>
            {!kept && (
              <button type="button" className="btn-secondary text-sm" onClick={() => setStep(0)} data-numbers-guide>
                Guide me through it
              </button>
            )}
          </div>
          {save.status === "saved" && !dirty && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-good-soft px-2.5 py-1.5 text-xs font-semibold text-good" role="status" data-numbers-saved>
              <Icon name="check" className="h-3.5 w-3.5" /> Saved. Your next analysis uses these numbers.
            </p>
          )}
          {save.status === "saved" && !dirty && (
            <p className="mt-3 flex flex-wrap gap-2">
              <Link href="/app/analyze" className="btn-primary text-sm">
                Analyze a house
              </Link>
              <Link href="/app/find" className="btn-secondary text-sm">
                Find deals
              </Link>
            </p>
          )}
        </section>

        {MONEY_GROUPS.map((group) => (
          <section key={group.id} className="card p-5 sm:p-6" data-numbers-group={group.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-ink-950">{group.heading}</h2>
              <button type="button" className="text-xs font-semibold text-ink-500 underline underline-offset-2" onClick={() => setMoney(typicalGroup(money, group.id))} data-numbers-reset={group.id}>
                Reset to typical
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">{group.about}</p>
            <div className="mt-4">
              <GroupBody group={group} money={money} set={setMoney} idPrefix={`edit-${group.id}`} />
            </div>
          </section>
        ))}

        {/* Under 1024 px it sticks above the phone's tab bar (components/app/nav.tsx TabBar, 68 px), not under it. */}
        <section className="card sticky bottom-[calc(80px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-3 p-4 shadow-[0_8px_30px_rgb(17_20_22/0.12)] lg:bottom-3" data-numbers-bar>
          <button type="button" className="btn-primary text-sm" disabled={!dirty || !!problem || save.status === "saving"} onClick={() => send(money)} data-numbers-save>
            {save.status === "saving" ? "Saving…" : kept ? "Save changes" : "Save my numbers"}
          </button>
          {kept && dirty && (
            <button type="button" className="btn-secondary text-sm" onClick={() => setMoney(kept)} data-numbers-undo>
              Undo changes
            </button>
          )}
          {kept && (
            <button type="button" className="text-xs font-semibold text-ink-500 underline underline-offset-2" onClick={backToTypical} disabled={save.status === "saving"} data-numbers-forget>
              Go back to the typical numbers
            </button>
          )}
          <span className="min-w-0 flex-1 text-xs text-ink-500" role="status">
            {problem ? <span className="font-semibold text-thin" data-numbers-problem>{problem}</span> : save.status === "error" ? <span className="font-semibold text-bad" data-numbers-error>{save.message}</span> : dirty ? "Not saved yet." : ""}
          </span>
        </section>
        {note}
      </div>
      <div className="lg:sticky lg:top-20 lg:self-start">
        <Example money={money} />
      </div>
    </div>
  );
}
