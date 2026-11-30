import type { RenovationPlan, PlanItem } from "@/lib/engine/renovation";
import { Block, money } from "./report-view";
import { ValueLadder } from "./value-ladder";
import { costsNote } from "@/lib/pricing/words";
import { EstMark, EstimateTag } from "@/components/ui/demo";
import type { FinderRepair } from "@/lib/engine/types";
import { REPAIR_NAME } from "@/lib/finder/no-photos";

const ACTION_STYLE: Record<PlanItem["action"], string> = {
  required: "bg-red-100 text-red-800",
  replace: "bg-brand-100 text-brand-700",
  refresh: "bg-brand-50 text-brand-700",
  inspect: "bg-amber-50 text-amber-800",
  skip: "bg-ink-100 text-ink-500",
};

/**
 * `costOnly`: no sold prices could be had for the house (lib/engine/renovation.ts costOnlyPlan): the plan says what
 * each part needs and what it costs, and has no value side. Nothing is said of what the house is worth as it is, what a
 * line adds or what it nets, and nothing is "ranked by profit".
 */
export function PlanView({ plan, demo = false, untested = false, costOnly = false, choice }: { plan: RenovationPlan; demo?: boolean; untested?: boolean; costOnly?: boolean; /** No photos read: the deal finder repair the plan is (Report.noPhotos). */ choice?: FinderRepair }) {
  // Since the owner's decision of 2026-11-30 the analysis' plan follows the photos: the estimate of what a part adds no
  // longer ranks or drops it, it only says where the work does not pay for itself by that rough estimate.
  const photos = plan.basis?.advice === "photos";
  // What rests on the value estimate carries #25's mark: DEMO's ESTIMATE on made-up sales, "est." on real ones.
  const mark = demo ? <EstimateTag className="ml-1.5" /> : untested ? <EstMark className="ml-1.5" /> : null;
  return (
    <Block title={choice ? "What to remodel: your repair choice" : costOnly ? "What to remodel, and what it costs" : photos ? "What to remodel: the work the photos show" : "What to remodel, ranked by profit"} demo={demo}>
      {costOnly ? (
        <p className="mb-3 text-sm text-ink-700" data-plan-cost-only>
          {choice ? `Your ${REPAIR_NAME[choice]} repair choice from the deal finder, priced; no photos were read.` : "What the photos show each part needs, priced."} <span className="font-medium text-ink-900">{plan.finishAdvice}</span>
        </p>
      ) : (
        <>
          <p className="mb-3 text-sm text-ink-700">
            As-is about {money(plan.asIsValue)}. Renovation can add up to {money(plan.uplift)}
            {Number.isFinite(plan.headroom) ? `, and the block will pay for about ${money(plan.headroom)} of it` : ""}.{" "}
            <span className="font-medium text-ink-900">{plan.finishAdvice}</span>
          </p>
          <ScopeLadder plan={plan} choice={choice} />
        </>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-ink-100/60 text-left text-xs uppercase tracking-wide text-ink-500">
            <tr>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">Cost</th>
              {!costOnly && (
                <th className="px-3 py-2 text-right font-medium">
                  Adds{photos && mark}
                </th>
              )}
              {!costOnly && <th className="px-3 py-2 text-right font-medium">Net</th>}
              <th className="px-3 py-2 font-medium">Why</th>
            </tr>
          </thead>
          <tbody>
            {plan.items.map((i) => (
              <tr key={i.key} className={`border-t border-ink-100 align-top ${i.action === "skip" ? "text-ink-400" : ""}`}>
                <td className="px-3 py-2">
                  <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${ACTION_STYLE[i.action]}`}>{i.action}</span>
                </td>
                <td className="px-3 py-2 font-medium whitespace-nowrap">{i.label}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{i.costLikely ? `${money(i.costLow)} – ${money(i.costHigh)}` : "—"}</td>
                {!costOnly && <td className="px-3 py-2 text-right tabular-nums">{i.valueAdded ? money(i.valueAdded) : "—"}</td>}
                {!costOnly && <td className={`px-3 py-2 text-right tabular-nums ${i.net < 0 && !photos ? "text-bad" : ""}`}>{i.costLikely || i.valueAdded ? money(i.net) : "—"}</td>}
                <td className="px-3 py-2 text-ink-700">
                  {i.reason}
                  {i.reasonEstimate && !costOnly && mark}
                  {i.estimateNote && !costOnly && (
                    <span className="mt-1 block" data-plan-pays>
                      {i.estimateNote}
                      {mark}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink-200 font-semibold">
              <td className="px-3 py-2" colSpan={2}>Total</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{money(plan.totals.costLow)} – {money(plan.totals.costHigh)}</td>
              {!costOnly && <td className="px-3 py-2 text-right tabular-nums">{money(plan.totals.valueAdded)}</td>}
              {!costOnly && <td className={`px-3 py-2 text-right tabular-nums ${plan.totals.net < 0 && !photos ? "text-bad" : ""}`}>{money(plan.totals.net)}</td>}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-500">
        <span data-costs-note>{costsNote(plan.basis?.priceList)}</span>
        {demo ? " What each item adds comes from the demo sales, so it is not real either." : ""}
        {untested ? " What each item adds follows the resale estimate above and placeholder shares of it, not these sales." : ""}
        {costOnly ? " No sold prices were found for this house, so nothing here says what an item adds to the resale." : ""}
      </p>
    </Block>
  );
}

/**
 * What a plan (or a scope chosen in Deal Studio's advisor) reaches: as-is, after it, fully renovated, the block's ceiling,
 * and what it leaves below par with what that costs in resale (2026-11-28). `scope`: the words for a scope the person
 * chose ("this scope") instead of the analysis' plan.
 */
export function ScopeLadder({ plan, scope = false, afterLabel, choice }: { plan: RenovationPlan; scope?: boolean; afterLabel?: string; /** No photos read: the deal finder repair the plan is. */ choice?: FinderRepair }) {
  const what = scope ? "this scope" : "this plan";
  return (
    <div className="card mb-3 p-4" data-scope-ladder>
      <ValueLadder
        asIs={plan.asIsValue}
        // Plans saved before 2026-11-28 have no afterPlanValue: their ladder is drawn as it was then.
        afterPlan={plan.afterPlanValue ?? plan.asIsValue + plan.totals.valueAdded}
        afterLabel={plan.afterPlanValue === undefined ? undefined : (afterLabel ?? `Resale after ${what} · the deal uses this`)}
        arv={plan.asIsValue + plan.uplift}
        ceiling={Number.isFinite(plan.headroom) ? plan.asIsValue + plan.headroom : null}
      />
      {plan.leftBelowPar && (
        <p className="mt-3 text-xs leading-relaxed text-ink-700" data-left-below-par>
          {plan.leftBelowPar.length === 0
            ? choice
              ? `${scope ? "This scope" : "The plan"} does every part your ${REPAIR_NAME[choice]} repair choice names, so the resale after it is the fully renovated value.`
              : `${scope ? "This scope" : "The plan"} brings every part the photos show below par up to par, so the resale after it is the fully renovated value.`
            : `Left below par by ${what}: ${plan.leftBelowPar.map((b) => `${b.label.toLowerCase()} (${b.why === "skipped" ? "left as it is" : "refreshed where a replace was needed"}${b.lost >= 1 ? `, ${money(b.lost)} of resale` : ""})`).join("; ")}.${plan.fullValue !== undefined && plan.afterPlanValue !== undefined && plan.afterPlanValue >= plan.fullValue ? " The block's ceiling stops the value there anyway, so this costs no resale." : ""}`}{" "}
          {choice ? "Parts it does not name are counted as at par: no photos were read to say otherwise." : "Parts not seen in the photos are counted as at par."}
        </p>
      )}
    </div>
  );
}
