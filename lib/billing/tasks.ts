/**
 * What must be done at Stripe after a change is recorded (the review of 2026-11-30, S3 and S4): a plan refunded or
 * disputed is stopped so it is not billed again; a second plan of the same person is stopped and its first payment
 * refunded. Each task is written in the same transaction as the change that calls for it (webhook.ts), so it cannot
 * be lost, and is tried until it is done:
 *   - right after the event that wrote it, and after every event a few waiting ones;
 *   - when the person's plan is read (lib/billing/me.ts);
 *   - from Admin → Payments ("Try again now").
 * One runner at a time per task (store.claimTask). Asking Stripe twice is harmless: a plan already stopped, or a
 * payment already refunded, counts as done (stripe.ts).
 */
import type { BillingStore } from "./store";

export interface TaskGateway {
  /** Stop a subscription at Stripe. Already stopped, or gone: done. */
  cancelSubscription(stripeSubscriptionId: string): Promise<void>;
  /** Refund the first paid payment of a subscription. Already refunded, or nothing paid: done. */
  refundFirstInvoice?(stripeSubscriptionId: string): Promise<void>;
}

const say = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\b(?:sk|rk|pk|whsec)_[A-Za-z0-9_*]+/g, "[key]").slice(0, 300);

export async function runTasks(store: BillingStore, gateway: TaskGateway, q: { userId?: string; limit: number; now?: () => Date }): Promise<{ done: number; failed: number }> {
  const now = q.now ?? (() => new Date());
  const tasks = await store.pendingTasks({ userId: q.userId, limit: q.limit });
  let done = 0;
  let failed = 0;
  for (const task of tasks) {
    if (!task.stripeSubscriptionId || !(await store.claimTask(task.id, now()))) continue;
    try {
      if (task.kind === "cancel_duplicate") {
        // The refund first: a plan stopped but not refunded is the worse half to be left with.
        if (!gateway.refundFirstInvoice) throw new Error("refunds cannot be made here");
        await gateway.refundFirstInvoice(task.stripeSubscriptionId);
      }
      await gateway.cancelSubscription(task.stripeSubscriptionId);
      await store.finishTask(task.id, { ok: true }, now());
      done += 1;
    } catch (err) {
      await store.finishTask(task.id, { ok: false, error: say(err) }, now()).catch(() => {});
      console.error("[billing] a task at Stripe failed; it will be tried again", task.kind, err instanceof Error ? err.name : err);
      failed += 1;
    }
  }
  return { done, failed };
}
