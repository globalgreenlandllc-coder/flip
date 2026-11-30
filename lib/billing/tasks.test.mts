import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryBillingStore } from "./store.ts";
import { MAX_ATTEMPTS, kick, nextTry, runTasks } from "./tasks.ts";

const T = new Date("2026-12-10T12:00:00Z");
const MIN = 60_000;
const add = (store: MemoryBillingStore, over: Partial<Parameters<MemoryBillingStore["addTask"]>[0]> = {}) =>
  store.addTask({ kind: "cancel_duplicate", userId: "ann", mode: "test", stripeSubscriptionId: "sub_2", paymentIntent: null, reason: "duplicate", ...over });

test("S4-b (the reviewer's probe): tasks of the other mode are never run with this key, and never stand in the way of this mode's", async () => {
  const store = new MemoryBillingStore();
  for (const n of [1, 2, 3]) await add(store, { userId: `u${n}`, stripeSubscriptionId: `sub_test_${n}` });
  await add(store, { kind: "cancel_subscription", mode: "live", stripeSubscriptionId: "sub_live_ann", reason: "dispute" });
  const tried: string[] = [];
  const gateway = { cancelSubscription: async (id: string) => void tried.push(`cancel ${id}`), refundFirstInvoice: async (id: string) => void tried.push(`refund ${id}`) };
  await runTasks(store, gateway, { mode: "live", limit: 3, now: () => T });
  assert.deepEqual(tried, ["cancel sub_live_ann"]);
  assert.deepEqual(store.tasks.map((t) => [t.mode, t.attempts, Boolean(t.doneAt)]), [["test", 0, false], ["test", 0, false], ["test", 0, false], ["live", 1, true]]);
  // Admin → Payments in live mode shows the test-mode ones apart, as waiting for a test key.
  assert.equal((await store.attention("live", T)).otherMode.length, 3);
});

test("a second plan is cancelled BEFORE its payment is refunded: a refund that cannot be made never leaves it billing", async () => {
  const store = new MemoryBillingStore();
  await add(store);
  const steps: string[] = [];
  let refunds = 0;
  const gateway = { cancelSubscription: async (id: string) => void steps.push(`cancel ${id}`), refundFirstInvoice: async (id: string) => (steps.push(`refund ${id}`), refunds++ === 0 ? Promise.reject(new Error("This key may not make refunds")) : undefined) };
  await runTasks(store, gateway, { mode: "test", limit: 5, now: () => T });
  assert.deepEqual(steps, ["cancel sub_2", "refund sub_2"]);
  assert.deepEqual([store.tasks[0].doneAt, store.tasks[0].lastError], [null, "This key may not make refunds"]);
  // Tried again later from the start: the cancel again (Stripe says it is already done), then the refund.
  await runTasks(store, gateway, { mode: "test", limit: 5, now: () => new Date(T.getTime() + 2 * MIN) });
  assert.deepEqual(steps, ["cancel sub_2", "refund sub_2", "cancel sub_2", "refund sub_2"]);
  assert.ok(store.tasks[0].doneAt);
});

test("a failing task waits longer before each try, is given up on after the last, and still runs on an admin's 'Try again now'", async () => {
  const store = new MemoryBillingStore();
  await add(store, { kind: "cancel_subscription", stripeSubscriptionId: "sub_1", reason: "refund" });
  let tries = 0;
  const down = { cancelSubscription: async () => (tries++, Promise.reject(new Error("Stripe is down"))) };
  // The waits: one minute, then twice as long each time, six hours at most.
  assert.deepEqual([1, 2, 3, 9].map((n) => (nextTry(n, T)!.getTime() - T.getTime()) / MIN), [1, 2, 4, 256]);
  assert.equal(nextTry(MAX_ATTEMPTS, T), null);
  let clock = T.getTime();
  await runTasks(store, down, { mode: "test", limit: 5, now: () => new Date(clock) });
  // Not before its time, however many events come.
  for (const s of [1, 10, 59]) await runTasks(store, down, { mode: "test", limit: 5, now: () => new Date(clock + s * 1000) });
  assert.equal(tries, 1);
  for (let i = 0; i < MAX_ATTEMPTS + 3; i++) {
    clock += 7 * 60 * MIN;
    await runTasks(store, down, { mode: "test", limit: 5, now: () => new Date(clock) });
  }
  const t = store.tasks[0];
  assert.deepEqual([tries, t.attempts, Boolean(t.gaveUpAt), t.doneAt], [MAX_ATTEMPTS, MAX_ATTEMPTS, true, null]);
  // Shown in either mode's Admin → Payments, not as "still being tried".
  for (const mode of ["test", "live"] as const) assert.deepEqual([(await store.attention(mode, new Date(clock))).gaveUp.length, (await store.attention(mode, new Date(clock))).failing.length], [1, 0], mode);
  // "Try again now" runs it whatever; done, it is done.
  await runTasks(store, { cancelSubscription: async () => {} }, { mode: "test", limit: 5, now: () => new Date(clock), force: true });
  assert.deepEqual([Boolean(t.doneAt), t.gaveUpAt], [true, null]);
});

test("one runner at a time on a copy of the server: a run asked for while one is going runs once more after it, never alongside", async () => {
  let running = 0;
  let most = 0;
  let runs = 0;
  const work = async () => {
    running++;
    most = Math.max(most, running);
    runs++;
    await new Promise((r) => setTimeout(r, 20));
    running--;
  };
  await Promise.all(Array.from({ length: 8 }, () => kick(work)));
  assert.deepEqual([most, runs], [1, 2]);
  // A failing run never throws to whoever asked.
  await kick(async () => Promise.reject(new Error("the database went away")));
});

test("one runner per task: a task held by another runner is passed over", async () => {
  const store = new MemoryBillingStore();
  await add(store);
  assert.equal(await store.claimTask(store.tasks[0].id, T), true);
  let asked = 0;
  await runTasks(store, { cancelSubscription: async () => void asked++, refundFirstInvoice: async () => {} }, { mode: "test", limit: 5, now: () => new Date(T.getTime() + MIN) });
  assert.equal(asked, 0);
  // A claim older than two minutes is a runner that died: taken again.
  await runTasks(store, { cancelSubscription: async () => void asked++, refundFirstInvoice: async () => {} }, { mode: "test", limit: 5, now: () => new Date(T.getTime() + 3 * MIN) });
  assert.equal(asked, 1);
});
