import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { resolveSettings } from "../plans/settings.ts";
import { MemoryBillingStore } from "../billing/store.ts";
import type { Gateway, StripeConfig } from "../billing/stripe.ts";
import { APP_MARK, type StripeEvent } from "../billing/webhook.ts";
import { createCheckoutHandler, createPortalHandler, createStatusHandler, createWebhookHandler, type BillingApiDeps } from "./billing.ts";

const T = new Date("2026-12-10T12:00:00Z");
const SITE = "https://www.example-flip.app";
const SECRET = "whsec_test_secret";
const stripe = new Stripe("sk_test_unit", { maxNetworkRetries: 0 });
const config = (mode: "test" | "live" = "test", webhookSecret: string | null = SECRET): StripeConfig => ({ key: `sk_${mode}_unit`, mode, webhookSecret, standIn: null, baseIgnored: false });

function gateway() {
  const sessions: unknown[] = [];
  const g: Gateway = {
    createCustomer: async (p) => `cus_${p.userId}`,
    createProduct: async (p) => `prod_${p.kind}`,
    createPrice: async (p) => `price_${p.kind}_${p.amountCents}`,
    createCheckout: async (p) => (sessions.push(p), { id: "cs_test_1", url: "https://checkout.stripe.test/pay/1" }),
    createPortalConfiguration: async () => "bpc_1",
    createPortal: async () => "https://billing.stripe.test/session/1",
    account: async () => ({ name: "Test", chargesEnabled: true, detailsSubmitted: true }),
    paymentContext: async () => null,
    cancelSubscription: async () => {},
    refundFirstInvoice: async () => {},
    subscription: async () => null,
  };
  return { g, sessions };
}

/** The database's per-window counter, as a map (prisma-store.ts countInWindow). */
function counter() {
  const counts = new Map<string, number>();
  return async (name: string, userId: string, windowMs: number, now: Date) => {
    const key = `${name}:${userId}:${Math.floor(now.getTime() / windowMs)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts.get(key)!;
  };
}

function api(over: Partial<BillingApiDeps> & { who?: string | null; admin?: boolean; mode?: "test" | "live" | null; selling?: boolean } = {}) {
  const store = new MemoryBillingStore();
  const { g, sessions } = gateway();
  const fresh: boolean[] = [];
  const deps: BillingApiDeps = {
    userId: async () => (over.who === undefined ? "ann" : over.who),
    email: async () => "ann@people.test",
    isAdmin: async () => over.admin ?? false,
    config: () => (over.mode === null ? null : config(over.mode ?? "test")),
    settings: async (o) => (fresh.push(o?.fresh === true), resolveSettings({ selling: over.selling ?? false }, {})),
    count: counter(),
    store,
    gateway: () => g,
    missing: () => false,
    problem: () => ({ status: 500, code: null, message: "Stripe refused the request." }),
    usage: async () => ({ used: 1, limit: 5, resetsOn: "2027-01-01" }),
    env: () => ({ VERCEL_PROJECT_PRODUCTION_URL: "www.example-flip.app" }),
    now: () => T,
    ...over,
  };
  return { deps, store, sessions, fresh };
}
const post = (path: string, body: unknown, origin: string | null = SITE) => new Request(`${SITE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });
const said = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });

test("checkout: only a signed-in person, from the site itself, to whom something is on sale", async () => {
  // Signed out.
  assert.deepEqual(await said(await createCheckoutHandler(api({ who: null }).deps)(post("/api/v1/billing/checkout", { kind: "report" }))), { status: 401, body: { error: "Sign in to use the API." } });
  // A test key: an admin may, nobody else, whatever the selling switch says.
  for (const selling of [false, true]) {
    const stranger = api({ admin: false, selling });
    assert.deepEqual(await said(await createCheckoutHandler(stranger.deps)(post("/api/v1/billing/checkout", { kind: "report" }))), { status: 403, body: { error: "Nothing is on sale yet." } });
    assert.equal(stranger.sessions.length, 0);
  }
  const admin = api({ admin: true });
  assert.deepEqual(await said(await createCheckoutHandler(admin.deps)(post("/api/v1/billing/checkout", { kind: "report" }))), { status: 200, body: { url: "https://checkout.stripe.test/pay/1", test: true } });
  // An address that is in the admins' list but not verified is not an admin's (isAdmin answers false for it): refused the same way.
  assert.equal((await createCheckoutHandler(api({ admin: false }).deps)(post("/api/v1/billing/checkout", { kind: "plan" }))).status, 403);
  // A live key: closed to everyone but admins until the owner's switch is on, then open to all.
  assert.equal((await createCheckoutHandler(api({ mode: "live", selling: false, admin: false }).deps)(post("/api/v1/billing/checkout", { kind: "plan" }))).status, 403);
  assert.equal((await createCheckoutHandler(api({ mode: "live", selling: false, admin: true }).deps)(post("/api/v1/billing/checkout", { kind: "plan" }))).status, 200);
  const open = api({ mode: "live", selling: true, admin: false });
  assert.deepEqual(await said(await createCheckoutHandler(open.deps)(post("/api/v1/billing/checkout", { kind: "plan" }))), { status: 200, body: { url: "https://checkout.stripe.test/pay/1", test: false } });
  // No key: nothing to buy with.
  assert.equal((await createCheckoutHandler(api({ mode: null, admin: true }).deps)(post("/api/v1/billing/checkout", { kind: "plan" }))).status, 503);
});

test("checkout: a request from another site's page is refused, and the return address is always the site's own", async () => {
  const open = api({ mode: "live", selling: true });
  const handler = createCheckoutHandler(open.deps);
  for (const origin of ["https://evil.example", "https://www.example-flip.app.evil.example", "http://www.example-flip.app", null]) {
    assert.deepEqual(await said(await handler(post("/api/v1/billing/checkout", { kind: "report" }, origin))), { status: 403, body: { error: "Open RenoFlip at its own address to do this." } }, String(origin));
  }
  assert.equal(open.sessions.length, 0);
  // The request's own URL (a Host header anyone can send) is not what the return address is built from.
  const res = await handler(new Request("https://evil.example/api/v1/billing/checkout", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ kind: "report" }) }));
  assert.equal(res.status, 200);
  const session = open.sessions[0] as { successUrl: string; cancelUrl: string };
  assert.deepEqual([session.successUrl, session.cancelUrl], [`${SITE}/app/billing/done?kind=report&session_id={CHECKOUT_SESSION_ID}`, `${SITE}/app/billing?canceled=1`]);
});

test("checkout: what to buy is one of two things; a body that is not that is turned away before Stripe is asked", async () => {
  const open = api({ mode: "live", selling: true });
  const handler = createCheckoutHandler(open.deps);
  for (const body of [{}, { kind: "gold" }, { kind: ["plan"] }, null, { kind: "plan ", price: 1 }]) assert.equal((await handler(post("/api/v1/billing/checkout", body))).status, 400, JSON.stringify(body));
  assert.equal((await handler(new Request(`${SITE}/api/v1/billing/checkout`, { method: "POST", headers: { origin: SITE }, body: "not json" }))).status, 400);
  assert.equal(open.sessions.length, 0);
  // A price or an amount the browser sends is never used: the session is made from the settings in force.
  await handler(post("/api/v1/billing/checkout", { kind: "plan", priceCents: 1, amount: 1 }));
  assert.equal((open.sessions[0] as { priceId: string }).priceId, "price_plan_12900");
  // Pressing Buy over and over: ten checkout pages in ten minutes, then a wait.
  const many = api({ mode: "live", selling: true });
  const again = createCheckoutHandler(many.deps);
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await again(post("/api/v1/billing/checkout", { kind: "report" }))).status);
  assert.deepEqual([statuses.filter((s) => s === 200).length, statuses.filter((s) => s === 429).length], [10, 2]);
  // The count is the database's, shared by every copy of the server: a second handler (another copy) sees the same.
  assert.equal((await createCheckoutHandler(many.deps)(post("/api/v1/billing/checkout", { kind: "report" }))).status, 429);
  // A count that cannot be taken opens nothing.
  const broken = api({ mode: "live", selling: true, count: async () => Promise.reject(new Error("db down")) });
  assert.equal((await createCheckoutHandler(broken.deps)(post("/api/v1/billing/checkout", { kind: "report" }))).status, 503);
  assert.equal(broken.sessions.length, 0);
});

test("checkout: a Stripe that fails is said plainly, with nothing of the failure passed on", async () => {
  const broken = api({ mode: "live", selling: true });
  broken.deps.gateway = () => ({ ...gateway().g, createCheckout: async () => Promise.reject(new Error("api key sk_live_secret is invalid")) });
  const res = await said(await createCheckoutHandler(broken.deps)(post("/api/v1/billing/checkout", { kind: "report" })));
  assert.deepEqual(res, { status: 502, body: { error: "The payment page could not be opened just now. Nothing was charged; try again in a minute." } });
});

test("the portal: for the person's own customer, from the site itself, whatever the selling switch says", async () => {
  const a = api({ mode: "live", selling: false });
  const handler = createPortalHandler(a.deps);
  assert.equal((await handler(post("/api/v1/billing/portal", {}))).status, 404);
  await a.store.linkCustomer("ann", "live", "cus_ann");
  assert.deepEqual(await said(await handler(post("/api/v1/billing/portal", {}))), { status: 200, body: { url: "https://billing.stripe.test/session/1" } });
  assert.equal((await handler(post("/api/v1/billing/portal", {}, "https://evil.example"))).status, 403);
  assert.equal((await createPortalHandler(api({ who: null }).deps)(post("/api/v1/billing/portal", {}))).status, 401);
});

test("the status the after-payment page asks: only the person's own purchase says anything, and asking changes nothing", async () => {
  const a = api({});
  const handler = createStatusHandler(a.deps);
  const ask = (session: string) => handler(new Request(`${SITE}/api/v1/billing/status?session_id=${session}`));
  assert.deepEqual((await said(await ask("cs_test_mine"))).body, { landed: false, report: null, zip: null, plan: null, usage: { used: 1, limit: 5, resetsOn: "2027-01-01" }, test: true });
  await a.store.addPurchase({ userId: "bob", mode: "test", kind: "report", credits: 1, amountCents: 900, status: "paid", stripeSessionId: "cs_test_bobs", stripePaymentIntentId: null, createdAt: T, expiresAt: new Date(T.getTime() + 1e10) });
  await a.store.addPurchase({ userId: "ann", mode: "test", kind: "report", credits: 1, amountCents: 900, status: "paid", stripeSessionId: "cs_test_mine", stripePaymentIntentId: null, createdAt: T, expiresAt: new Date(T.getTime() + 1e10) });
  // Somebody else's session id, or one that is not an id at all: nothing.
  for (const session of ["cs_test_bobs", "", "cs_test_mine' or 1=1", "../../etc"]) assert.equal((await said(await ask(encodeURIComponent(session)))).body.landed, false, session);
  assert.deepEqual((await said(await ask("cs_test_mine"))).body.report, { credits: 1, status: "paid" });
  assert.equal(a.store.purchases.length, 2);
  assert.equal((await createStatusHandler(api({ who: null }).deps)(new Request(`${SITE}/api/v1/billing/status?session_id=cs_test_mine`))).status, 401);
});

// ---- the webhook ----

/** What the route hands Next's `after()`: kept here, and run when the test says. */
function later() {
  const waiting: (() => Promise<unknown>)[] = [];
  return { after: (work: () => Promise<unknown>) => void waiting.push(work), waiting, run: () => Promise.all(waiting.splice(0).map((w) => w())) };
}
function hook(mode: "test" | "live" = "test", secret: string | null = SECRET) {
  const store = new MemoryBillingStore();
  const l = later();
  const handler = createWebhookHandler({ config: () => config(mode, secret), verify: (raw, signature, s) => stripe.webhooks.constructEvent(raw, signature, s) as unknown as StripeEvent, store, gateway: () => gateway().g, after: l.after });
  return { store, handler, later: l };
}
const reportEvent = (id = "evt_1", livemode = false) =>
  JSON.stringify({ id, type: "checkout.session.completed", created: Math.floor(T.getTime() / 1000), livemode, data: { object: { id: "cs_test_r1", mode: "payment", payment_status: "paid", payment_intent: "pi_1", customer: "cus_ann", amount_total: 900, metadata: { app: APP_MARK, userId: "ann", kind: "report", credits: "1" } } } });
const signed = (payload: string, secret = SECRET, timestamp = Math.floor(Date.now() / 1000)) => stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp });
const deliver = (handler: (req: Request) => Promise<Response>, payload: string, signature: string | null) => handler(new Request(`${SITE}/api/billing/stripe-webhook`, { method: "POST", headers: signature ? { "stripe-signature": signature } : {}, body: payload }));

test("the webhook: a good signature over the exact bytes is applied; needs no session", async () => {
  const { store, handler } = hook();
  const payload = reportEvent();
  assert.deepEqual(await said(await deliver(handler, payload, signed(payload))), { status: 200, body: { received: true, outcome: "applied" } });
  assert.equal(await store.creditsLeft({ userId: "ann", mode: "test", at: T }), 1);
});

test("the webhook: a missing signature, a wrong one, another secret's, or a body changed by one byte grants nothing", async () => {
  const { store, handler } = hook();
  const payload = reportEvent();
  assert.equal((await deliver(handler, payload, null)).status, 400);
  assert.equal((await deliver(handler, payload, "t=1,v1=deadbeef")).status, 400);
  assert.equal((await deliver(handler, payload, "nonsense")).status, 400);
  assert.equal((await deliver(handler, payload, signed(payload, "whsec_someone_elses"))).status, 400);
  // The signature of one body does not carry to another: the credits raised from 1 to 9.
  assert.equal((await deliver(handler, payload.replace('"credits":"1"', '"credits":"9"'), signed(payload))).status, 400);
  // Parsed and written out again is not the bytes that were signed.
  assert.equal((await deliver(handler, JSON.stringify(JSON.parse(payload), null, 1), signed(payload))).status, 400);
  assert.deepEqual([store.purchases.length, store.events.length], [0, 0]);
});

test("the webhook: an old delivery replayed is refused by its age, and a fresh one replayed is applied once", async () => {
  const { store, handler } = hook();
  const payload = reportEvent();
  // Signed ten minutes ago: past Stripe's five minutes.
  assert.equal((await deliver(handler, payload, signed(payload, SECRET, Math.floor(Date.now() / 1000) - 600))).status, 400);
  assert.equal(store.purchases.length, 0);
  // The same fresh delivery captured and sent again, ten times at once.
  const header = signed(payload);
  const all = await Promise.all(Array.from({ length: 10 }, () => deliver(handler, payload, header).then(said)));
  assert.deepEqual([all.filter((r) => r.body.outcome === "applied").length, all.filter((r) => r.body.outcome === "duplicate").length, all.every((r) => r.status === 200)], [1, 9, true]);
  assert.equal(store.purchases.length, 1);
});

test("the webhook: not set up answers 503; an event of the other mode is refused; a failure in handling answers 500 and keeps nothing", async () => {
  const payload = reportEvent();
  assert.equal((await deliver(hook("test", null).handler, payload, signed(payload))).status, 503);
  const none = createWebhookHandler({ config: () => null, verify: () => Promise.reject(new Error("never")) as never, store: new MemoryBillingStore(), gateway: () => gateway().g, after: later().after });
  assert.equal((await deliver(none, payload, signed(payload))).status, 503);
  // A live event at a test key's endpoint (it could only carry this signature by a mistake of set-up).
  const live = reportEvent("evt_live", true);
  const t = hook("test");
  assert.equal((await deliver(t.handler, live, signed(live))).status, 400);
  assert.equal(t.store.purchases.length, 0);
  // The database fails mid-way: 500, so Stripe sends it again; nothing was kept; the next delivery applies it.
  const f = hook();
  const add = f.store.addPurchase.bind(f.store);
  let fail = true;
  f.store.addPurchase = async (p) => {
    await add(p);
    if (fail) throw new Error("gone");
  };
  assert.equal((await deliver(f.handler, payload, signed(payload))).status, 500);
  assert.deepEqual([f.store.purchases.length, f.store.events.length], [0, 0]);
  fail = false;
  assert.deepEqual(await said(await deliver(f.handler, payload, signed(payload))), { status: 200, body: { received: true, outcome: "applied" } });
  // Too large a body is not read into the handler at all.
  assert.equal((await deliver(hook().handler, "x".repeat(1_000_001), signed("x"))).status, 413);
});

// ---- the review of 2026-11-30 ----

test("S7: the portal is limited per person too; the Selling switch is read fresh when buying", async () => {
  const a = api({ mode: "live", selling: true });
  await a.store.linkCustomer("ann", "live", "cus_ann");
  const portal = createPortalHandler(a.deps);
  const codes = [];
  for (let i = 0; i < 22; i++) codes.push((await portal(post("/api/v1/billing/portal", {}))).status);
  assert.deepEqual([codes.filter((c) => c === 200).length, codes.filter((c) => c === 429).length], [20, 2]);
  await createCheckoutHandler(a.deps)(post("/api/v1/billing/checkout", { kind: "report" }));
  assert.equal(a.fresh.at(-1), true);
});

test("a subscriber buying a report waits for that report, not for the plan they already have", async () => {
  const a = api({});
  await a.store.putSubscription({ userId: "ann", mode: "test", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", stripePriceId: null, priceCents: 3900, periodStart: T, periodEnd: new Date(T.getTime() + 30 * 86_400_000), cancelAtPeriodEnd: false, stripeCreatedAt: T, eventAt: T });
  const ask = (kind: string) => createStatusHandler(a.deps)(new Request(`${SITE}/api/v1/billing/status?kind=${kind}&session_id=cs_test_newreport`));
  assert.equal((await said(await ask("report"))).body.landed, false);
  assert.equal((await said(await ask("plan"))).body.landed, true);
  await a.store.addPurchase({ userId: "ann", mode: "test", kind: "report", credits: 1, amountCents: 900, status: "paid", stripeSessionId: "cs_test_newreport", stripePaymentIntentId: null, createdAt: T, expiresAt: new Date(T.getTime() + 1e10) });
  assert.equal((await said(await ask("report"))).body.landed, true);
});

test("the webhook asks Stripe what a plan is now: a crossed 'created' cannot leave a paid plan incomplete", async () => {
  const store = new MemoryBillingStore();
  const { g } = gateway();
  const now = { ...g, subscription: async () => ({ id: "sub_9", customer: "cus_ann", status: "active", metadata: { app: APP_MARK, userId: "ann" }, items: { data: [{ current_period_start: Math.floor(T.getTime() / 1000), current_period_end: Math.floor(T.getTime() / 1000) + 30 * 86_400, price: { id: "p", unit_amount: 3900 } }] } }) };
  const handler = createWebhookHandler({ config: () => config("test"), verify: (raw, signature, s) => stripe.webhooks.constructEvent(raw, signature, s) as unknown as StripeEvent, store, gateway: () => now, after: later().after });
  const created = JSON.stringify({ id: "evt_c", type: "customer.subscription.created", created: Math.floor(Date.now() / 1000), livemode: false, data: { object: { id: "sub_9", customer: "cus_ann", status: "incomplete", metadata: { app: APP_MARK, userId: "ann" } } } });
  assert.deepEqual(await said(await deliver(handler, created, signed(created))), { status: 200, body: { received: true, outcome: "applied" } });
  assert.equal(store.subs[0].status, "active");
});

// ---- the re-check of 2026-11-30 ----

test("the webhook answers Stripe before anything is done at Stripe: a slow, failing task holds up neither the answer nor the status page", async () => {
  const store = new MemoryBillingStore();
  const { g } = gateway();
  let cancels = 0;
  // A Stripe whose cancel takes half a second and then fails, every time.
  const failing: Gateway = { ...g, cancelSubscription: () => (cancels++, new Promise<void>((_, no) => setTimeout(() => no(new Error("Stripe is slow and then refuses")), 500))) };
  const l = later();
  const handler = createWebhookHandler({ config: () => config("test"), verify: (raw, signature, s) => stripe.webhooks.constructEvent(raw, signature, s) as unknown as StripeEvent, store, gateway: () => failing, after: l.after });
  await store.addTask({ kind: "cancel_subscription", userId: "ann", mode: "test", stripeSubscriptionId: "sub_x", paymentIntent: null, reason: "refund" });
  const payload = reportEvent();
  const started = Date.now();
  const res = await deliver(handler, payload, signed(payload));
  assert.equal(res.status, 200);
  assert.ok(Date.now() - started < 300, `answered in ${Date.now() - started} ms`);
  // Nothing was asked of Stripe before the answer; the work is handed to after(), once.
  assert.deepEqual([cancels, l.waiting.length], [0, 1]);
  // Run after the answer: it asks, fails, and the task waits for a later try (it is not tried again at once).
  await l.run();
  assert.deepEqual([cancels, store.tasks[0].attempts, Boolean(store.tasks[0].nextTryAt), store.tasks[0].doneAt], [1, 1, true, null]);
  const again = reportEvent("evt_2");
  assert.equal((await deliver(handler, again, signed(again))).status, 200);
  await l.run();
  assert.equal(cancels, 1);
  // The page the person lands on asks nothing of the tasks.
  const a = api({});
  const counted = { cancel: 0 };
  a.deps.gateway = () => ({ ...gateway().g, cancelSubscription: async () => void counted.cancel++ });
  await a.store.addTask({ kind: "cancel_subscription", userId: "ann", mode: "test", stripeSubscriptionId: "sub_y", paymentIntent: null, reason: "refund" });
  assert.equal((await createStatusHandler(a.deps)(new Request(`${SITE}/api/v1/billing/status?kind=plan&session_id=cs_test_x`))).status, 200);
  assert.equal(counted.cancel, 0);
});

test("the webhook runs only the tasks of its own key's mode: old test-mode tasks that always fail never stand in the way of a live one", async () => {
  const store = new MemoryBillingStore();
  const { g } = gateway();
  const tried: string[] = [];
  const live: Gateway = { ...g, cancelSubscription: async (id) => void tried.push(id) };
  const l = later();
  const handler = createWebhookHandler({ config: () => config("live"), verify: (raw, signature, s) => stripe.webhooks.constructEvent(raw, signature, s) as unknown as StripeEvent, store, gateway: () => live, after: l.after });
  for (const n of [1, 2, 3, 4, 5, 6]) await store.addTask({ kind: "cancel_duplicate", userId: `u${n}`, mode: "test", stripeSubscriptionId: `sub_test_${n}`, paymentIntent: null, reason: "duplicate" });
  await store.addTask({ kind: "cancel_subscription", userId: "ann", mode: "live", stripeSubscriptionId: "sub_live_ann", paymentIntent: null, reason: "dispute" });
  const payload = reportEvent("evt_live_1", true);
  assert.equal((await deliver(handler, payload, signed(payload))).status, 200);
  await l.run();
  assert.deepEqual(tried, ["sub_live_ann"]);
  assert.ok(store.tasks.find((t) => t.mode === "live")?.doneAt);
  assert.equal(store.tasks.filter((t) => t.mode === "test" && t.attempts > 0).length, 0);
  // Admin → Payments in live mode lists the test-mode ones apart, as waiting for a test key.
  assert.equal((await store.attention("live", T)).otherMode.length, 6);
});

test("checkout: ZIP codes are one to five five-digit ZIP codes; anything else is turned away before Stripe is asked; the search they are for travels with them", async () => {
  const open = api({ mode: "live", selling: true });
  const handler = createCheckoutHandler(open.deps);
  for (const zips of [undefined, [], "98000", ["9800"], ["98000", 98001], ["98000", "abc"], ["98000", "98001", "98002", "98003", "98004", "98005"]]) {
    assert.equal((await handler(post("/api/v1/billing/checkout", { kind: "zip", zips }))).status, 400, JSON.stringify(zips));
  }
  assert.equal(open.sessions.length, 0);
  assert.equal((await handler(post("/api/v1/billing/checkout", { kind: "zip", zips: ["98001", "98001"], searchZips: ["98000", "98001"], priceCents: 1 }))).status, 200);
  const s = open.sessions[0] as { kind: string; zips: string[]; credits: number; priceId: string; successUrl: string; cancelUrl: string };
  assert.deepEqual([s.kind, s.zips, s.credits, s.priceId], ["zip", ["98001"], 1, "price_zip_1500"]);
  assert.equal(s.cancelUrl, `${SITE}/app/find?zips=98000%2C98001`);
  assert.equal(s.successUrl, `${SITE}/app/billing/done?kind=zip&session_id={CHECKOUT_SESSION_ID}&zips=98000%2C98001`);
  // A search that is not ZIP codes is left out: back to the ones bought.
  await handler(post("/api/v1/billing/checkout", { kind: "zip", zips: ["98002"], searchZips: ["<script>"] }));
  assert.equal((open.sessions[1] as { cancelUrl: string }).cancelUrl, `${SITE}/app/find?zips=98002`);
  // Not on sale to this person: nothing.
  assert.equal((await createCheckoutHandler(api({ mode: "live", selling: false }).deps)(post("/api/v1/billing/checkout", { kind: "zip", zips: ["98000"] }))).status, 403);
});

test("the status the after-payment page asks, for ZIP codes: the person's own, the ones that payment opened, and whether they still are", async () => {
  const a = api({});
  const handler = createStatusHandler(a.deps);
  const ask = (session: string, kind = "zip") => handler(new Request(`${SITE}/api/v1/billing/status?session_id=${session}&kind=${kind}`));
  assert.equal((await said(await ask("cs_test_zips"))).body.landed, false);
  await a.store.addPurchase({ userId: "ann", mode: "test", kind: "zip", credits: 2, used: 2, amountCents: 3000, status: "paid", stripeSessionId: "cs_test_zips", stripePaymentIntentId: "pi_zips", createdAt: T, expiresAt: new Date(T.getTime() + 7 * 86_400_000) });
  const purchase = (await a.store.purchaseBySession("cs_test_zips"))!;
  for (const zip of ["98000", "98001"]) await a.store.addZipPass({ userId: "ann", mode: "test", zip, source: "purchase", purchaseId: purchase.id, startsAt: T, until: new Date(T.getTime() + 7 * 86_400_000), endedAt: null, searchedAt: null, failedAt: null });
  // Another purchase's pass of theirs is not this payment's.
  await a.store.addZipPass({ userId: "ann", mode: "test", zip: "98009", source: "purchase", purchaseId: "pur_other", startsAt: T, until: new Date(T.getTime() + 7 * 86_400_000), endedAt: null, searchedAt: null, failedAt: null });
  const landed = (await said(await ask("cs_test_zips"))).body as { landed: boolean; report: unknown; zip: { status: string; zips: { zip: string; until: string; open: boolean }[] } };
  assert.deepEqual([landed.landed, landed.report, landed.zip.status, landed.zip.zips], [true, null, "paid", [{ zip: "98000", until: "2026-12-17T12:00:00.000Z", open: true }, { zip: "98001", until: "2026-12-17T12:00:00.000Z", open: true }]]);
  // A ZIP-code payment is not a single analysis: asked as one, it has not landed.
  assert.equal((await said(await ask("cs_test_zips", "report"))).body.landed, false);
  // Somebody else asking about it learns nothing.
  const other = createStatusHandler({ ...a.deps, userId: async () => "bob" });
  assert.deepEqual([(await said(await other(new Request(`${SITE}/api/v1/billing/status?session_id=cs_test_zips&kind=zip`)))).body.landed, (await said(await other(new Request(`${SITE}/api/v1/billing/status?session_id=cs_test_zips&kind=zip`)))).body.zip], [false, null]);
  // Refunded: closed, and said so.
  await a.store.endPurchase(purchase.id, "refunded", T);
  await a.store.endZipPasses(purchase.id, T);
  const closed = (await said(await ask("cs_test_zips"))).body as { zip: { status: string; zips: { open: boolean }[] } };
  assert.deepEqual([closed.zip.status, closed.zip.zips.map((z) => z.open)], ["refunded", [false, false]]);
});
