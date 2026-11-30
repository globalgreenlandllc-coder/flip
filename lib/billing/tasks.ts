/**
 * What must be done at Stripe after a change is recorded (the review of 2026-11-30, S3 and S4): a plan refunded or
 * disputed is stopped so it is not billed again; a second plan of the same person is stopped and its first payment
 * refunded. Each task is written in the same transaction as the change that calls for it (webhook.ts), so it cannot
 * be lost.
 *
 * How they are run (the re-check of 2026-11-30):
 *   - only AFTER the answer has gone: the webhook answers Stripe first and runs them with Next's `after()`
 *     (lib/api/billing.ts); Admin → Payments' "Try again now" runs them on the admin's press. Never while a page is
 *     being made, and never before Stripe has its answer, so a slow or failing Stripe slows nothing anyone waits for;
 *   - only the tasks of the mode of the key that is connected: a test-mode task can only be done with a test key, and
 *     never stands in the way of a live one (Admin → Payments lists the other mode's apart);
 *   - one runner at a time on each copy of the server (kick), and one per task in the database (store.claimTask, an
 *     atomic claim);
 *   - a task that fails waits longer before each new try (a minute, then twice as long each time, six hours at most),
 *     and after MAX_ATTEMPTS tries is given up on: Admin → Payments shows it, in either mode, for a person to see to.
 *     "Try again now" still runs it.
 *   - a second plan is CANCELLED before its payment is refunded: a refund that cannot be made (Stripe refuses it) never
 *     leaves the second plan billing every month. A task whose cancel went through and whose refund did not is tried
 *     again from the start; asking Stripe twice is harmless (a plan already stopped, or a payment already refunded,
 *     counts as done: stripe.ts).
 */
import type { StripeMode } from "./rules";
import type { BillingStore, Task } from "./store";

export interface TaskGateway {
  /** Stop a subscription at Stripe. Already stopped, or gone: done. */
  cancelSubscription(stripeSubscriptionId: string): Promise<void>;
  /** Refund the subscription's own first paid invoice. Already refunded, or nothing paid: done. */
  refundFirstInvoice?(stripeSubscriptionId: string): Promise<void>;
}

/** Tries before a task is given up on: about eight and a half hours of waiting in all. */
export const MAX_ATTEMPTS = 10;
const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 6 * 3_600_000;

/** When to try a task again after its `attempts`-th failed try; null: given up. */
export function nextTry(attempts: number, at: Date): Date | null {
  if (attempts >= MAX_ATTEMPTS) return null;
  return new Date(at.getTime() + Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** Math.max(0, attempts - 1)));
}

const say = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\b(?:sk|rk|pk|whsec)_[A-Za-z0-9_*]+/g, "[key]").slice(0, 300);

async function runOne(task: Task, gateway: TaskGateway): Promise<void> {
  if (!task.stripeSubscriptionId) throw new Error("the task names no plan");
  // The cancel first: a second plan stopped but not yet refunded bills nobody again.
  await gateway.cancelSubscription(task.stripeSubscriptionId);
  if (task.kind === "cancel_duplicate") {
    if (!gateway.refundFirstInvoice) throw new Error("refunds cannot be made here");
    await gateway.refundFirstInvoice(task.stripeSubscriptionId);
  }
}

/**
 * Run the tasks of this mode that are due (with `force`, every open one of the mode). A task another runner holds is
 * passed over. Each try is kept on the task: done, or its error and when it will be tried next.
 */
export async function runTasks(store: BillingStore, gateway: TaskGateway, q: { mode: StripeMode; limit: number; now?: () => Date; force?: boolean }): Promise<{ done: number; failed: number }> {
  const now = q.now ?? (() => new Date());
  const tasks = await store.pendingTasks({ mode: q.mode, limit: q.limit, now: now(), force: q.force });
  let done = 0;
  let failed = 0;
  for (const task of tasks) {
    if (!(await store.claimTask(task.id, now(), q.force))) continue;
    try {
      await runOne(task, gateway);
      await store.finishTask(task.id, { ok: true }, now());
      done += 1;
    } catch (err) {
      const at = now();
      const next = nextTry(task.attempts + 1, at);
      await store.finishTask(task.id, { ok: false, error: say(err), nextTryAt: next }, at).catch(() => {});
      console.error(`[billing] a task at Stripe failed; ${next ? "it will be tried again" : "given up on: Admin → Payments shows it"}`, task.kind, err instanceof Error ? err.name : err);
      failed += 1;
    }
  }
  return { done, failed };
}

/** The runner on this copy of the server (kept on the process: Next builds the server in several bundles). */
const memory = globalThis as unknown as { __renoflipTasks?: { running: Promise<void> | null; again: boolean } };
const runner = (memory.__renoflipTasks ??= { running: null, again: false });

/**
 * Run `work` unless it is already running on this copy of the server; if it is, it runs once more when it is done
 * (so a task written while a run was under way is not left waiting for the next event). Never throws.
 */
export function kick(work: () => Promise<unknown>): Promise<void> {
  if (runner.running) {
    runner.again = true;
    return runner.running;
  }
  runner.running = (async () => {
    do {
      runner.again = false;
      await work().catch((err) => console.error("[billing] tasks could not be run", err instanceof Error ? err.name : err));
    } while (runner.again);
  })().finally(() => {
    runner.running = null;
  });
  return runner.running;
}
