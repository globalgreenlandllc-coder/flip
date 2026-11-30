/**
 * The usage record with report credits joined on (lib/usage/limits.ts UsageStore, the three optional methods): the
 * runs stay where they were (the UsageRun table), the credits are the billing store's. A run counts, and keeps its
 * credit, when it gives a result (a house from Find deals with no photos, worked from the repair choice, included) or
 * once the AI has read its photos; one that ends before either ("free", "refused"), or is taken off the record, gives
 * its credit back.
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
    async finish(id, outcome) {
      await base.finish(id, outcome);
      // Not paid for (no answer from the AI): the credit is the person's again.
      if (outcome.status === "free" || outcome.status === "refused") await giveBack(id);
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
