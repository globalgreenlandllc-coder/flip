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
  const deps = { cancelSubscription: async () => {}, refundFirstInvoice: async () => {} };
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
  const deps = { cancelSubscription: async () => {}, refundFirstInvoice: async () => {} };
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
    await store.finishTask(tasks[0].id, { ok: false, error: "Stripe is down" }, now);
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
