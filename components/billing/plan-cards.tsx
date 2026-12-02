import type { ReactNode } from "react";
import { pricingWords, type PlanSettings } from "@/lib/plans/settings";

/**
 * The two things RenoFlip sells, as cards: the single listing analysis and the monthly plan (2026-12-01). The prices
 * and what each gives are the settings in force (lib/plans), the same words on the landing page, on Plan & billing, on
 * "Choose how to continue" and in the admin's preview.
 *
 * `sale` says what the card may claim:
 *   "soon"  nothing can be bought here (no live key, or the owner's switch is off): "Coming soon", no button;
 *   "open"  on sale: the slot holds the way to buy;
 *   "test"  an admin on a test key: the slot holds a buy button, and the card says no real money moves.
 */
export function PlanCards({ settings, pictures, finder = true, sale, report, plan, hasPlan = false }: { settings: PlanSettings; pictures: boolean; /** Find deals runs here (real sold prices are connected). */ finder?: boolean; sale: "soon" | "open" | "test"; report?: ReactNode; plan?: ReactNode; hasPlan?: boolean }) {
  const words = pricingWords(settings, pictures, finder);
  const cards = [
    { key: "report", kicker: "Pay as you go", name: "Single listing analysis", price: words.report.price, per: "once", gives: words.report.gives, slot: report },
    { key: "plan", kicker: "Keep exploring", name: "Monthly plan", price: words.plan.price, per: "a month", gives: words.plan.gives, slot: plan },
  ] as const;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2" data-plan-cards={sale}>
      {cards.map((c) => (
        <div key={c.key} className="flex min-w-0 flex-col rounded-[16px] border border-[#dfe3e8] bg-white p-6" data-plan-card={c.key} {...(sale === "soon" && !(c.key === "plan" && hasPlan) ? { "data-coming-plan": "" } : {})}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6574]">{c.kicker}</p>
            {/* Someone already on the plan is told so, whatever is on sale now (the owner may have switched selling off since). */}
            {c.key === "plan" && hasPlan ? (
              <span className="rounded-full bg-good-soft px-2.5 py-0.5 text-[11px] font-bold text-good" data-your-plan>Your plan</span>
            ) : sale === "soon" ? (
              <span className="rounded-[4px] border border-[#d5dae1] bg-[#f3f4f7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#4d5562]">Coming soon</span>
            ) : sale === "test" ? (
              <span className="rounded-[4px] border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900" data-test-mode>Test mode: no real money</span>
            ) : null}
          </div>
          <h4 className="mt-4 text-lg font-bold">{c.name}</h4>
          <p className="mt-3">
            <span className="text-4xl font-semibold tracking-tight" data-plan-price>{c.price}</span> <span className="text-sm text-[#596170]">{c.per}</span>
          </p>
          <p className="mt-3 text-sm leading-relaxed text-[#596170]" data-plan-gives>{c.gives}</p>
          {sale !== "soon" && c.slot && <div className="mt-5">{c.slot}</div>}
        </div>
      ))}
    </div>
  );
}
