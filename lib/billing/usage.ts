/**
 * The usage record with single analyses bought (report credits) joined on (lib/usage/limits.ts UsageStore, the
 * optional methods): the runs and the free first analyses stay where they were (the UsageRun and FreeAnalysisUse
 * tables), the credits are the billing store's. A run keeps its credit only when it gives a result (a house from Find
 * deals with no photos, worked from the repair choice, included); one that ends any other way ("failed", "free",
 * "refused"), or is taken off the record, gives its credit back (2026-12-01: retrying a failed run is never a second
 * charge).
 */
import type { UsageStore } from "../usage/limits";
import type { StripeMode } from "./rules";
import type { BillingStore } from "./store";

export function usageWithCredits(base: UsageStore, billing: BillingStore, mode: StripeMode | null): UsageStore {
  // No Stripe key: nobody can have a credit, and nothing is asked.
  if (!mode) return base;
  const giveBack = (id: string) => billing.release(id).catch((err) => console.error("[billing] a report credit could not be given back", err instanceof Error ? err.name : err));
  return {
    start: (run) => base.start(run),
    counts: (q) => base.counts(q),
    monthUsed: (q) => base.monthUsed(q),
    takeFirst: base.takeFirst ? (q) => base.takeFirst!(q) : undefined,
    firstCount: base.firstCount ? (q) => base.firstCount!(q) : undefined,
    async finish(id, outcome) {
      await base.finish(id, outcome);
      // No result: the credit is the person's again.
      if (outcome.status !== "ok") await giveBack(id);
    },
    async discard(id) {
      await base.discard(id);
      await giveBack(id);
    },
    settle: (q) => billing.settle({ ...q, mode }),
    onCredit: (q) => billing.onCredit(q),
    creditsLeft: (q) => billing.creditsLeft({ ...q, mode }),
  };
}
