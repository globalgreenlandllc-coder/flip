import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * The payment records against a real Postgres: what the memory store cannot show, the database's own guarantees under
 * requests that really do arrive together. Opt-in: it writes rows, so it runs only when FLIP_TEST_DATABASE_URL names a
 * database on this machine that already has the migrations applied:
 *
 *   FLIP_TEST_DATABASE_URL=postgresql://flip@127.0.0.1:54329/flip_stand npm test
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;

test("the database store: an event applied once under parallel delivery, credits never overspent in a burst, one customer and one price per person and amount", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaBillingStore: store, billingFigures } = await import("./prisma-store.ts");
  const { prismaUsageStore } = await import("../usage/prisma-store.ts");
  const { usageWithCredits } = await import("./usage.ts");
  const { handleEvent, APP_MARK } = await import("./webhook.ts");
  const { admit, DEFAULT_LIMITS } = await import("../usage/limits.ts");
  const { db } = await import("../db.ts");
  const tag = `t${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
  const ann = `ann_${tag}`;
  const now = new Date();
  const created = Math.floor(now.getTime() / 1000);
  const deps = {};
  const session = (id: string, credits: number, pi: string) => ({ id: `evt_${tag}_${id}`, type: "checkout.session.completed", created, livemode: false, data: { object: { id: `cs_${tag}_${id}`, mode: "payment", payment_status: "paid", payment_intent: pi, customer: `cus_${tag}`, amount_total: 900, metadata: { app: APP_MARK, userId: ann, kind: "report", credits: String(credits) } } } });
  try {
    // The same event, twenty deliveries at the same moment: applied once.
    const event = session("a", 2, `pi_${tag}_a`);
    const outcomes = await Promise.all(Array.from({ length: 20 }, () => handleEvent(store, event, deps)));
    assert.deepEqual([outcomes.filter((o) => o.outcome === "applied").length, outcomes.filter((o) => o.outcome === "duplicate").length], [1, 19]);
    assert.equal(await store.creditsLeft({ userId: ann, mode: "test", at: now }), 2);
    assert.equal(await store.customerOf(ann, "test"), `cus_${tag}`);
    assert.deepEqual(await store.userOfCustomer(`cus_${tag}`), { userId: ann, mode: "test" });

    // A handling that throws keeps nothing, the event's id included.
    await assert.rejects(store.once({ id: `evt_${tag}_boom`, type: "x", mode: "test", stripeCreated: now }, async (tx) => {
      await tx.linkCustomer(`bob_${tag}`, "test", `cus_${tag}_bob`);
      throw new Error("boom");
    }));
    assert.equal(await store.customerOf(`bob_${tag}`, "test"), null);
    assert.equal(await db.billingEvent.count({ where: { id: `evt_${tag}_boom` } }), 0);

    // A burst at the edge: 3 of the month's 5 used, 2 credits, twenty runs at once. Exactly 4 get in: 2 on the month, 2 on credits.
    const usage = usageWithCredits(prismaUsageStore, store, "test");
    const limits = { ...DEFAULT_LIMITS, monthlyAnalyses: 5, analysesPerWindow: 999, attemptsPerWindow: 999, dailyAnalysesAll: 100_000 };
    for (let i = 0; i < 3; i++) {
      const g = await admit(usage, limits, { userId: ann, kind: "analyze", at: new Date(now.getTime() + i) });
      assert.equal(g.ok, true);
      if (g.ok) await usage.finish(g.runId, { status: "ok" });
    }
    const gates = await Promise.all(Array.from({ length: 20 }, (_, i) => admit(usage, limits, { userId: ann, kind: "analyze", at: new Date(now.getTime() + 10 + i) })));
    const got = gates.filter((g) => g.ok);
    assert.deepEqual([got.length, got.filter((g) => g.ok && g.usage.usedCredit).length], [4, 2]);
    assert.equal(await store.creditsLeft({ userId: ann, mode: "test", at: now }), 0);
    assert.equal(await db.usageRun.count({ where: { userId: ann } }), 7);
    assert.equal(await store.onCredit({ userId: ann, since: new Date(now.getTime() - 1000) }), 2);
    // One of the credit runs ends without an answer from the AI: its credit comes back, once, however often it is released.
    const onCredit = got.find((g) => g.ok && g.usage.usedCredit);
    if (onCredit?.ok) {
      await usage.finish(onCredit.runId, { status: "free" });
      await Promise.all(Array.from({ length: 5 }, () => store.release(onCredit.runId)));
    }
    assert.equal(await store.creditsLeft({ userId: ann, mode: "test", at: now }), 1);
    // A refund in full takes the unused credit back and leaves the used one.
    const refund = { id: `evt_${tag}_refund`, type: "charge.refunded", created: created + 5, livemode: false, data: { object: { id: "ch_1", refunded: true, payment_intent: `pi_${tag}_a`, customer: `cus_${tag}` } } };
    assert.equal((await handleEvent(store, refund, deps)).outcome, "applied");
    const [purchase] = await store.purchasesOf(ann, "test");
    assert.deepEqual([purchase.status, purchase.credits, purchase.used], ["refunded", 1, 1]);
    assert.equal(await store.creditsLeft({ userId: ann, mode: "test", at: now }), 0);

    // Whose customer: the first kept stays, under ten at once; a customer is never two people's.
    await Promise.all(Array.from({ length: 10 }, (_, i) => store.linkCustomer(`cat_${tag}`, "test", `cus_${tag}_cat${i}`)));
    assert.match((await store.customerOf(`cat_${tag}`, "test")) ?? "", new RegExp(`^cus_${tag}_cat\\d$`));
    await store.linkCustomer(`dan_${tag}`, "test", `cus_${tag}`);
    assert.equal(await store.customerOf(`dan_${tag}`, "test"), null);
    assert.equal(await db.billingCustomer.count({ where: { userId: `cat_${tag}` } }), 1);
    // The same person has their own customer in each mode.
    await store.linkCustomer(ann, "live", `cus_${tag}_live`);
    assert.deepEqual([await store.customerOf(ann, "test"), await store.customerOf(ann, "live")], [`cus_${tag}`, `cus_${tag}_live`]);

    // One price per mode, kind and amount, under ten at once: everyone gets the one that was kept.
    const amount = 100_000 - Math.floor(Math.random() * 50_000);
    const kept = await Promise.all(Array.from({ length: 10 }, (_, i) => store.savePrice({ mode: "test", kind: "plan", amountCents: amount, stripeProductId: `prod_${tag}`, stripePriceId: `price_${tag}_${i}` })));
    assert.equal(new Set(kept).size, 1);
    assert.equal((await store.priceFor("test", "plan", amount))?.stripePriceId, kept[0]);
    await store.forgetPrice(kept[0]);
    assert.equal(await store.priceFor("test", "plan", amount), null);

    // A plan as its events say, and the admin page's figures.
    const subEvent = (type: string, status: string, at: number) => ({ id: `evt_${tag}_${type}_${at}`, type, created: at, livemode: false, data: { object: { id: `sub_${tag}`, customer: `cus_${tag}`, status, metadata: { app: APP_MARK, userId: ann }, items: { data: [{ current_period_start: created, current_period_end: created + 30 * 86_400, price: { id: "price_x", unit_amount: 3900 } }] } } } });
    await handleEvent(store, subEvent("customer.subscription.created", "active", created), deps);
    const figures = await billingFigures("test", now);
    assert.ok(figures.subscribers >= 1);
    assert.ok(figures.lastEvent !== null);
    await handleEvent(store, subEvent("customer.subscription.deleted", "canceled", created + 10), deps);
    assert.equal((await handleEvent(store, subEvent("customer.subscription.updated", "active", created + 20), deps)).outcome, "ignored");
    assert.equal((await store.subscriptionsOf(ann, "test"))[0].status, "canceled");
  } finally {
    const users = { startsWith: "" };
    void users;
    await db.usageRun.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingCreditUse.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingPurchase.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingSubscription.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingCustomer.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingEvent.deleteMany({ where: { id: { startsWith: `evt_${tag}` } } });
    await db.billingPrice.deleteMany({ where: { stripeProductId: `prod_${tag}` } });
    await db.$disconnect();
  }
});

test("the database under requests at once: crossing events about one plan, the per-person counter, one runner per task, a waiting refund used once", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaBillingStore: store, countInWindow } = await import("./prisma-store.ts");
  const { handleEvent, APP_MARK } = await import("./webhook.ts");
  const { db } = await import("../db.ts");
  const tag = `r${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const T = Math.floor(Date.now() / 1000) - 100;
  const deps = {};
  const sub = (n: number, status: string) => ({ id: `sub_${tag}_${n}`, customer: `cus_${tag}_${n}`, status, metadata: { app: APP_MARK, userId: `u${n}_${tag}` }, items: { data: [{ current_period_start: T, current_period_end: T + 30 * 86_400, price: { id: "p", unit_amount: 3900 } }] } });
  const ev = (n: number, type: string, status: string, created: number) => ({ id: `evt_${tag}_${n}_${type}`, type, created, livemode: false, data: { object: sub(n, status) } });
  try {
    // B1 (the review's probe): "created (incomplete)" at T and "updated (active)" at T+2, handled at the same moment,
    // in either order; and the same second, "updated (active)" then "created (incomplete)".
    let stale = 0;
    for (let n = 0; n < 30; n++) {
      const pair = [handleEvent(store, ev(n, "customer.subscription.updated", "active", T + 2), deps), handleEvent(store, ev(n, "customer.subscription.created", "incomplete", n % 3 === 0 ? T + 2 : T), deps)];
      await Promise.all(n % 2 ? pair.reverse() : pair);
      if ((await db.billingSubscription.findUnique({ where: { stripeSubscriptionId: `sub_${tag}_${n}` }, select: { status: true } }))?.status !== "active") stale++;
    }
    assert.equal(stale, 0);

    // The per-person counter: thirty at once each get their own number; another window starts again.
    const now = new Date();
    const counts = await Promise.all(Array.from({ length: 30 }, () => countInWindow("checkout", `ann_${tag}`, 600_000, now)));
    assert.deepEqual([...counts].sort((a, b) => a - b), Array.from({ length: 30 }, (_, i) => i + 1));
    assert.equal(await countInWindow("checkout", `ann_${tag}`, 600_000, new Date(now.getTime() + 600_000)), 1);

    // One runner per task, however many try to take it at once; a claim gone stale may be taken again.
    await store.tx((tx) => tx.addTask({ kind: "cancel_subscription", userId: `ann_${tag}`, mode: "test", stripeSubscriptionId: `sub_${tag}_task`, paymentIntent: null, reason: "dispute" }));
    await store.tx((tx) => tx.addTask({ kind: "cancel_subscription", userId: `ann_${tag}`, mode: "test", stripeSubscriptionId: `sub_${tag}_task`, paymentIntent: null, reason: "dispute" }));
    const tasks = await db.billingTask.findMany({ where: { userId: `ann_${tag}` } });
    assert.equal(tasks.length, 1);
    const claims = await Promise.all(Array.from({ length: 10 }, () => store.claimTask(tasks[0].id, now)));
    assert.equal(claims.filter(Boolean).length, 1);
    assert.equal(await store.claimTask(tasks[0].id, new Date(now.getTime() + 3 * 60_000)), true);
    await store.finishTask(tasks[0].id, { ok: false, error: "Stripe is down", nextTryAt: new Date(now.getTime() + 60_000) }, now);
    assert.deepEqual((await store.attention("test", now)).failing.filter((t) => t.userId === `ann_${tag}`).map((t) => [t.attempts, t.lastError]), [[1, "Stripe is down"]]);

    // A refund that came before its purchase: taken once, however many grants race for it.
    await store.tx((tx) => tx.addTask({ kind: "reversal", userId: `ann_${tag}`, mode: "test", stripeSubscriptionId: null, paymentIntent: `pi_${tag}`, reason: "refund" }));
    const taken = await Promise.all(Array.from({ length: 6 }, () => store.tx((tx) => tx.takeReversal(`pi_${tag}`, now))));
    assert.deepEqual(taken.filter(Boolean), ["refund"]);
  } finally {
    await db.billingSubscription.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingCustomer.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingEvent.deleteMany({ where: { id: { startsWith: `evt_${tag}` } } });
    await db.billingTask.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.dataCache.deleteMany({ where: { key: { contains: tag } } });
    await db.$disconnect();
  }
});

test("the database, the re-check of 2026-11-30: the newer of two plans is the duplicate in any order, one reversal per payment however many race, tasks by mode with a wait, disputes kept until cleared", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaBillingStore: store } = await import("./prisma-store.ts");
  const { handleEvent, APP_MARK } = await import("./webhook.ts");
  const { runTasks, MAX_ATTEMPTS } = await import("./tasks.ts");
  const { db } = await import("../db.ts");
  const tag = `q${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const T = Math.floor(Date.now() / 1000) - 100;
  const DAY = 86_400;
  const stripe = new Map<string, unknown>();
  const plan = (id: string, user: string, created: number, status = "active") => ({ id, customer: `cus_${user}`, status, created, metadata: { app: APP_MARK, userId: user }, items: { data: [{ current_period_start: T, current_period_end: T + 30 * DAY, price: { id: "p", unit_amount: 3900 } }] } });
  // A Stripe that answers with what it has now, a little late, as the real one may.
  const deps = { subscription: async (id: string) => (await new Promise((r) => setTimeout(r, Math.random() * 20)), stripe.get(id) ?? null) };
  let n = 0;
  const ev = (type: string, object: unknown, created = T + 5) => ({ id: `evt_${tag}_${++n}`, type, created, livemode: false, data: { object } });
  try {
    // S3-b: two plans of one person paid at the same moment; their events handled at once, in either order, many times.
    let wrong = 0;
    for (let i = 0; i < 12; i++) {
      const user = `u${i}_${tag}`;
      const older = `sub_${tag}_${i}_old`;
      const newer = `sub_${tag}_${i}_new`;
      stripe.set(older, plan(older, user, T));
      stripe.set(newer, plan(newer, user, T + 60));
      const jobs = [handleEvent(store, ev("customer.subscription.updated", plan(newer, user, T + 60)), deps), handleEvent(store, ev("customer.subscription.updated", plan(older, user, T)), deps), handleEvent(store, ev("invoice.paid", { id: `in_${newer}`, subscription: newer, lines: { data: [{ period: { start: T, end: T + 30 * DAY } }] } }), deps)];
      await Promise.all(i % 2 ? jobs.reverse() : jobs);
      const rows = await db.billingSubscription.findMany({ where: { userId: user } });
      const dup = rows.filter((r) => r.duplicateOf);
      if (!(dup.length === 1 && dup[0].stripeSubscriptionId === newer && dup[0].duplicateOf === older)) wrong++;
    }
    assert.equal(wrong, 0);
    const dupTasks = await db.billingTask.findMany({ where: { userId: { endsWith: tag }, kind: "cancel_duplicate" } });
    assert.equal(dupTasks.length, 12);
    assert.ok(dupTasks.every((t) => t.stripeSubscriptionId?.endsWith("_new")));

    // A refund and a dispute of the same payment not recorded yet, arriving together, many at once: one reversal.
    const ann = `ann_${tag}`;
    await store.linkCustomer(ann, "test", `cus_${ann}`);
    const ctx = { paymentContext: async () => ({ customer: `cus_${ann}`, paymentIntent: `pi_${tag}`, subscription: null, periodStart: null, periodEnd: null }) };
    await Promise.all([
      ...Array.from({ length: 4 }, () => handleEvent(store, ev("charge.refunded", { id: `ch_${tag}`, refunded: true, payment_intent: `pi_${tag}`, customer: `cus_${ann}` }), ctx)),
      ...Array.from({ length: 4 }, (_, k) => handleEvent(store, ev("charge.dispute.created", { id: `dp_${tag}_${k % 2}`, charge: `ch_${tag}`, payment_intent: `pi_${tag}` }), ctx)),
    ]);
    assert.equal(await db.billingTask.count({ where: { userId: ann, kind: "reversal", doneAt: null } }), 1);
    // Each dispute is one record (two disputes here, each sent twice); buying is refused until an admin clears them.
    assert.equal(await db.billingDispute.count({ where: { userId: ann } }), 2);
    assert.equal(await store.hasDispute(ann, "test"), true);
    assert.equal(await store.clearDisputes(ann, "test", "Owner", new Date()), 2);
    assert.equal(await store.hasDispute(ann, "test"), false);
    assert.equal((await store.attention("test", new Date())).cleared.filter((d) => d.userId === ann).length, 2);

    // Tasks by mode: old test ones that always fail never hold up a live one; a failure waits; ten tries, then given up.
    const who = `t_${tag}`;
    for (const k of [1, 2, 3, 4]) await store.tx((tx) => tx.addTask({ kind: "cancel_duplicate", userId: who, mode: "test", stripeSubscriptionId: `sub_${tag}_t${k}`, paymentIntent: null, reason: "duplicate" }));
    await store.tx((tx) => tx.addTask({ kind: "cancel_subscription", userId: who, mode: "live", stripeSubscriptionId: `sub_${tag}_live`, paymentIntent: null, reason: "dispute" }));
    // Only this test's tasks (the database may hold others'), taken from the store's own query, mode filter and all.
    const mine = (await db.billingTask.findMany({ where: { userId: who } })).map((t) => t.id);
    const ownOnly = { ...store, pendingTasks: async (q: Parameters<typeof store.pendingTasks>[0]) => (await store.pendingTasks({ ...q, limit: 500 })).filter((t) => mine.includes(t.id)).slice(0, q.limit) };
    const tried: string[] = [];
    const ok = { cancelSubscription: async (id: string) => void tried.push(id) };
    const now = new Date();
    await runTasks(ownOnly, ok, { mode: "live", limit: 3, now: () => now });
    assert.deepEqual(tried, [`sub_${tag}_live`]);
    const bad = { cancelSubscription: async () => Promise.reject(new Error("a similar object exists in live mode")) };
    let clock = now.getTime();
    await runTasks(ownOnly, bad, { mode: "test", limit: 10, now: () => new Date(clock) });
    await runTasks(ownOnly, bad, { mode: "test", limit: 10, now: () => new Date(clock + 1_000) });
    assert.deepEqual((await db.billingTask.findMany({ where: { userId: who, mode: "test" } })).map((t) => t.attempts), [1, 1, 1, 1]);
    for (let k = 0; k < MAX_ATTEMPTS + 2; k++) {
      clock += 7 * 3_600_000;
      await runTasks(ownOnly, bad, { mode: "test", limit: 10, now: () => new Date(clock) });
    }
    const after = await db.billingTask.findMany({ where: { userId: who, mode: "test" } });
    assert.ok(after.every((t) => t.attempts === MAX_ATTEMPTS && t.gaveUpAt && !t.doneAt), JSON.stringify(after.map((t) => [t.attempts, t.gaveUpAt])));
    assert.ok((await store.attention("live", new Date(clock))).gaveUp.filter((t) => t.userId === who).length === 4);
  } finally {
    await db.billingSubscription.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingCustomer.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingEvent.deleteMany({ where: { id: { startsWith: `evt_${tag}` } } });
    await db.billingTask.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingDispute.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.$disconnect();
  }
});

test("the database store, ZIP codes: one free ZIP code per account under requests that arrive together; a ZIP-code purchase is never an analysis credit; passes pulled forward, marked searched, counted", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL is not a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaBillingStore: store, billingFigures, recentZipPasses } = await import("./prisma-store.ts");
  const { handleEvent, APP_MARK } = await import("./webhook.ts");
  const { openUntil } = await import("./zip-pass.ts");
  const { db } = await import("../db.ts");
  const tag = `z${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
  const ann = `ann_${tag}`;
  const now = new Date();
  const created = Math.floor(now.getTime() / 1000);
  const DAY = 86_400_000;
  const paid = (id: string, zips: string, pi: string, at = created) => ({ id: `evt_${tag}_${id}`, type: "checkout.session.completed", created: at, livemode: false, data: { object: { id: `cs_${tag}_${id}`, mode: "payment", payment_status: "paid", payment_intent: pi, customer: `cus_${tag}`, amount_total: 1500 * zips.split(",").length, metadata: { app: APP_MARK, userId: ann, kind: "zip", zips } } } });
  const before = await billingFigures("test", now);
  try {
    // Twenty requests at the same moment, each for another ZIP code: the account has one free ZIP code, not twenty.
    const zips = Array.from({ length: 20 }, (_, i) => String(98100 + i));
    const taken = await Promise.all(zips.map((zip) => store.takeFreeZip({ userId: ann, zip, at: now, mode: "test" })));
    assert.equal(taken.filter(Boolean).length, 1);
    const free = taken.find(Boolean)!;
    assert.deepEqual((await store.zipPassesOf(ann)).map((p) => [p.zip, p.source, p.mode, p.searchedAt]), [[free.zip, "free", "free", null]]);
    // The same ZIP code again: the same pass. Given back unsearched: theirs again; searched: kept.
    assert.equal((await store.takeFreeZip({ userId: ann, zip: free.zip, at: now, mode: "test" }))?.id, free.id);
    await store.returnFreeZip({ userId: ann, passId: free.id });
    assert.equal((await store.zipPassesOf(ann)).length, 0);
    const again = (await store.takeFreeZip({ userId: ann, zip: "98100", at: now, mode: "test" }))!;
    await store.markZipsSearched({ userId: ann, zips: ["98100"], at: now, mode: "test" });
    await store.returnFreeZip({ userId: ann, passId: again.id });
    assert.deepEqual((await store.zipPassesOf(ann)).map((p) => [p.zip, p.searchedAt?.getTime()]), [["98100", now.getTime()]]);

    // Bought: the same notice twenty times at once opens its ZIP codes once.
    const first = paid("a", "98200,98201", `pi_${tag}_a`);
    const outcomes = await Promise.all(Array.from({ length: 20 }, () => handleEvent(store, first, { now: () => now.getTime() })));
    assert.equal(outcomes.filter((o) => o.outcome === "applied").length, 1);
    const bought = (await store.zipPassesOf(ann)).filter((p) => p.source === "purchase");
    assert.deepEqual(bought.map((p) => [p.zip, p.mode, Math.round((p.until.getTime() - p.startsAt.getTime()) / DAY)]), [["98200", "test", 7], ["98201", "test", 7]]);
    // Never an analysis credit, even with its count of uses wiped.
    await db.billingPurchase.updateMany({ where: { userId: ann, kind: "zip" }, data: { used: 0 } });
    assert.equal(await store.creditsLeft({ userId: ann, mode: "test", at: now }), 0);
    const run = await db.usageRun.create({ data: { userId: ann, kind: "analyze", status: "ok" } });
    assert.equal(await store.settle({ userId: ann, mode: "test", runId: run.id, at: now, periodStart: new Date(now.getTime() - DAY), quota: 0, startedSince: new Date(now.getTime() - DAY) }), "none");

    // Paid again for 98200, then the first payment refunded in full: the second one's days start then.
    await handleEvent(store, paid("b", "98200", `pi_${tag}_b`, created + 60), { now: () => now.getTime() + 60_000 });
    const refundAt = new Date(now.getTime() + DAY);
    await handleEvent(store, { id: `evt_${tag}_refund`, type: "charge.refunded", created: Math.floor(refundAt.getTime() / 1000), livemode: false, data: { object: { id: `ch_${tag}`, refunded: true, payment_intent: `pi_${tag}_a`, customer: `cus_${tag}` } } }, { now: () => refundAt.getTime() });
    const after = await store.zipPassesOf(ann);
    assert.equal(after.filter((p) => p.endedAt !== null).length, 2);
    const open = openUntil(after, "98200", new Date(refundAt.getTime() + 1000), "test");
    assert.ok(open && Math.abs(open.getTime() - (Math.floor(refundAt.getTime() / 1000) * 1000 + 7 * DAY)) < 2000, String(open));
    assert.equal(openUntil(after, "98201", new Date(refundAt.getTime() + 1000), "test"), null);

    // A search of the one still open could not read it: said on the pass; one that has ended is not touched.
    await store.markZipsFailed({ userId: ann, zips: ["98200", "98201"], at: new Date(refundAt.getTime() + 1000), mode: "test" });
    const marked = await store.zipPassesOf(ann);
    assert.deepEqual(marked.filter((p) => p.source === "purchase").map((p) => [p.zip, p.endedAt !== null, p.failedAt !== null]).sort(), [["98200", false, true], ["98200", true, false], ["98201", true, false]]);

    // Admin → Payments: the one that stands is counted, and the list says which were searched.
    const figures = await billingFigures("test", now);
    assert.deepEqual([figures.zipsSold - before.zipsSold, figures.freeZips - before.freeZips], [1, 1]);
    const listed = (await recentZipPasses("test", 200)).filter((p) => p.userId === ann);
    assert.deepEqual(listed.map((p) => [p.zip, Boolean(p.searchedAt)]).sort(), [["98100", true], ["98200", false], ["98200", false], ["98201", false]]);
  } finally {
    await db.usageRun.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingZipPass.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingPurchase.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingCustomer.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingEvent.deleteMany({ where: { id: { startsWith: `evt_${tag}` } } });
    await db.billingTask.deleteMany({ where: { userId: { endsWith: tag } } });
  }
});

test("the database store, the monthly plan's ZIP codes and Check homes: never more than the plan includes, or than a ZIP code lets be checked, under requests that arrive together; a look that gave no result gives its place back", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL is not a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaBillingStore: store } = await import("./prisma-store.ts");
  const { planZipsUsed } = await import("./zip-pass.ts");
  const { db } = await import("../db.ts");
  const tag = `k${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
  const ann = `ann_${tag}`;
  const T = new Date();
  const cycle = new Date(T.getTime() - 3 * 86_400_000);
  try {
    // Six searches at once, each asking for one of a plan's three ZIP codes: three are opened, no more.
    const asked = ["98300", "98301", "98302", "98303", "98304", "98305"];
    const made = (await Promise.all(asked.map((zip) => store.takePlanZips({ userId: ann, mode: "test", zips: [zip], at: T, periodStart: cycle, allowance: 3 })))).flat();
    const mine = await store.zipPassesOf(ann);
    assert.deepEqual([made.length, mine.length, mine.every((p) => p.source === "plan" && p.mode === "test" && p.purchaseId === null), planZipsUsed(mine, cycle, "test")], [3, 3, true, 3]);
    // One open already needs none of the plan's, whatever room there is.
    assert.deepEqual(await store.takePlanZips({ userId: ann, mode: "test", zips: [made[0].zip], at: T, periodStart: new Date(T.getTime() + 1), allowance: 3 }), []);
    // Given back while never searched; kept for good once it was.
    await store.returnFreeZip({ userId: ann, passId: made[2].id });
    await store.markZipsSearched({ userId: ann, zips: [made[1].zip], at: T, mode: "test" });
    await store.returnFreeZip({ userId: ann, passId: made[1].id });
    assert.deepEqual((await store.zipPassesOf(ann)).map((p) => p.id).sort(), [made[0].id, made[1].id].sort());
    // Check homes: two presses at once, three homes each, in a ZIP code that lets five be checked: five places, no more.
    const open = made[0].zip;
    const homes = (ids: string[]) => ids.map((id) => ({ id, zip: open }));
    const both = await Promise.all([["a", "b", "c"], ["d", "e", "f"]].map((ids) => store.reserveZipChecks({ userId: ann, mode: "test", at: T, homes: homes(ids), perPass: 5 })));
    const allowed = both.flatMap((b) => b.allowed);
    assert.deepEqual([allowed.length, both.flatMap((b) => b.refused).length, (await store.zipChecksOf(ann)).length], [5, 1, 5]);
    // Three gave a result, two did not: those two places are free again.
    const placeOf = (id: string) => both.flatMap((b) => b.places).find((p) => p.id === id)!;
    await store.finishZipChecks({ userId: ann, at: T, done: allowed.slice(0, 3).map(placeOf), failed: allowed.slice(3).map(placeOf) });
    assert.deepEqual((await store.zipChecksOf(ann)).map((c) => c.status), ["done", "done", "done"]);
    // One done goes again for nothing; two new ones take the last places; the next is refused.
    const again = await store.reserveZipChecks({ userId: ann, mode: "test", at: T, homes: homes([allowed[0], "x", "y", "z"]), perPass: 5 });
    assert.deepEqual([again.allowed, again.refused, again.places.filter((p) => p.own).map((p) => p.id), again.zips], [[allowed[0], "x", "y"], ["z"], ["x", "y"], [{ zip: open, used: 5, of: 5 }]]);
    // A look at a home another look has reserved: failing, it gives back nothing that is not its own; a result is
    // written on the home's own pass even where the reservation it went ahead on is gone (the review of 2026-12-02).
    const mate = await store.reserveZipChecks({ userId: ann, mode: "test", at: T, homes: homes(["x"]), perPass: 5 });
    assert.deepEqual(mate.places.map((p) => [p.id, p.own]), [["x", false]]);
    await store.finishZipChecks({ userId: ann, at: T, done: [], failed: mate.places.filter((p) => p.own) });
    assert.equal((await store.zipChecksOf(ann)).filter((c) => c.listingId === "x" && c.status === "reserved").length, 1);
    await store.finishZipChecks({ userId: ann, at: T, done: [], failed: again.places.filter((p) => p.own && p.id === "x") });
    await store.finishZipChecks({ userId: ann, at: T, done: mate.places, failed: [] });
    assert.deepEqual((await store.zipChecksOf(ann)).filter((c) => c.listingId === "x").map((c) => c.status), ["done"]);
    // A place held by a look that never came back is let go after ten minutes, and taken up again as the same row.
    const late = await store.reserveZipChecks({ userId: ann, mode: "test", at: new Date(T.getTime() + 11 * 60_000), homes: homes(["x", "y", "z"]), perPass: 5 });
    // (x holds a result now, so it goes again for nothing; y's reservation ran out and is taken up again; z has no place.)
    assert.deepEqual([late.allowed, late.refused, late.places.map((p) => [p.id, p.own]), (await store.zipChecksOf(ann)).length], [["x", "y"], ["z"], [["x", false], ["y", true]], 5]);
    // A ZIP code that is not open to them lets nothing be checked.
    const closed = await store.reserveZipChecks({ userId: ann, mode: "test", at: T, homes: [{ id: "q", zip: "98399" }, { id: "r", zip: null }], perPass: 5 });
    assert.deepEqual([closed.allowed, closed.refused], [[], ["q", "r"]]);
    // The plan's billing cycle taken back (refunded, disputed): the ZIP codes its allowance opened close; one of the
    // cycle before, and another person's, do not.
    const bob = `bob_${tag}`;
    await store.tx((tx) => tx.addZipPass({ userId: ann, mode: "test", zip: "98390", source: "plan", purchaseId: null, startsAt: new Date(cycle.getTime() - 86_400_000), until: new Date(cycle.getTime() + 6 * 86_400_000), endedAt: null, searchedAt: null, failedAt: null }));
    await store.takePlanZips({ userId: bob, mode: "test", zips: ["98300"], at: T, periodStart: cycle, allowance: 3 });
    await store.tx((tx) => tx.endPlanZips({ userId: ann, mode: "test", from: cycle, at: T }));
    const afterRefund = await store.zipPassesOf(ann);
    assert.deepEqual(afterRefund.map((p) => [p.zip, Boolean(p.endedAt)]).sort(), [[made[0].zip, true], [made[1].zip, true], ["98390", false]].sort());
    assert.equal((await store.zipPassesOf(bob)).every((p) => !p.endedAt), true);
  } finally {
    await db.billingZipCheck.deleteMany({ where: { userId: { endsWith: tag } } });
    await db.billingZipPass.deleteMany({ where: { userId: { endsWith: tag } } });
  }
});
