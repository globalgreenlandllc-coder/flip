import { test } from "node:test";
import assert from "node:assert/strict";
import { BudgetExhausted, DEFAULT_DATA_BUDGET, MemoryDataStore, budgetUsed, dataBudgetFromEnv, reserve, subscriberShare, withoutPersonShare, type DataBudget, type DataStore } from "./budget.ts";

const AT = new Date("2026-11-10T10:00:00.000Z");
const days = (n: number) => new Date(AT.getTime() + n * 86_400_000);
const BUDGET: DataBudget = { requests: 3, perPerson: 2, windowDays: 31 };
const ask = (store: DataStore, userId: string | null = null, at = AT, budget = BUDGET) => reserve(store, budget, { provider: "rentcast", kind: "property", userId, at });
const refused = (scope: "all" | "person") => (err: unknown) => err instanceof BudgetExhausted && err.scope === scope;

test("the budget lets its number of requests through and refuses the next, which leaves no trace", async () => {
  const store = new MemoryDataStore();
  for (let i = 0; i < 3; i++) await store.finish(await ask(store), { status: "billed", httpStatus: 200 });
  await assert.rejects(() => ask(store), refused("all"));
  assert.equal(store.requests.length, 3, "the refused request is not on the record");
  assert.deepEqual(await budgetUsed(store, BUDGET, "rentcast", AT), { used: 3, of: 3 });
});

test("a refusal says when one more opens up: the day the oldest request leaves the 31 days", async () => {
  const store = new MemoryDataStore();
  await store.finish(await ask(store, null, days(-20)), { status: "billed" });
  await store.finish(await ask(store, null, days(-5)), { status: "billed" });
  await store.finish(await ask(store, null, days(-1)), { status: "billed" });
  await assert.rejects(() => ask(store), (err) => err instanceof BudgetExhausted && err.opensAt.toISOString() === days(11).toISOString());
  // Eleven days on, the oldest has left the window and one goes through.
  await ask(store, null, days(11.01));
});

test("what RentCast does not bill does not count; what it may have billed does", async () => {
  const store = new MemoryDataStore();
  // Three answered 404 (an address that is not on record): free.
  for (let i = 0; i < 3; i++) await store.finish(await ask(store), { status: "free", httpStatus: 404 });
  // One that timed out, one never marked as finished (the function died), one answered: all three count.
  await store.finish(await ask(store), { status: "unknown" });
  await ask(store);
  await store.finish(await ask(store), { status: "billed", httpStatus: 200 });
  await assert.rejects(() => ask(store), refused("all"));
});

test("one person cannot use up what everyone's results depend on", async () => {
  const store = new MemoryDataStore();
  await store.finish(await ask(store, "ann"), { status: "billed" });
  await store.finish(await ask(store, "ann"), { status: "billed" });
  await assert.rejects(() => ask(store, "ann"), refused("person"));
  // The third is still there for somebody else, and a script (nobody) has no share to run out of.
  await store.finish(await ask(store, "bob"), { status: "billed" });
  await assert.rejects(() => ask(store, "bob"), refused("all"));
  await assert.rejects(() => ask(store, null), refused("all"));
});

test("a budget of any size holds in every stretch of 31 days, whatever day a billing month starts on", async () => {
  const store = new MemoryDataStore();
  let sent = 0;
  // Ask four times a day for a hundred days.
  const when: Date[] = [];
  for (let hour = 0; hour < 100 * 24; hour += 6) {
    const at = new Date(AT.getTime() + hour * 3_600_000);
    try {
      await store.finish(await ask(store, null, at), { status: "billed" });
      when.push(at);
      sent++;
    } catch (err) {
      assert.ok(err instanceof BudgetExhausted);
    }
  }
  assert.ok(sent >= 9, `only ${sent} were let through in a hundred days`);
  for (const start of when) {
    const inWindow = when.filter((at) => at >= start && at.getTime() < start.getTime() + 31 * 86_400_000).length;
    assert.ok(inWindow <= BUDGET.requests, `${inWindow} requests in the 31 days from ${start.toISOString()}`);
  }
});

test("requests that arrive together see each other: a burst never gets past the budget", async () => {
  // A store that answers slowly, so every request is written down before any is counted.
  class Slow extends MemoryDataStore {
    async counted(q: Parameters<MemoryDataStore["counted"]>[0]) {
      await new Promise((r) => setTimeout(r, 5));
      return super.counted(q);
    }
  }
  const store = new Slow();
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => ask(store)));
  const through = results.filter((r) => r.status === "fulfilled").length;
  assert.ok(through <= BUDGET.requests, `${through} got through a budget of ${BUDGET.requests}`);
  assert.equal(store.requests.length, through);
});

test("no count, no request: when the count cannot be taken the request is taken back and nothing is sent", async () => {
  class Broken extends MemoryDataStore {
    async counted(): Promise<never> {
      throw new Error("db down");
    }
  }
  const store = new Broken();
  await assert.rejects(() => ask(store), /db down/);
  assert.equal(store.requests.length, 0);
});

test("the budget's settings: defaults, a number from the project, and 0 for off", () => {
  assert.deepEqual(dataBudgetFromEnv({}), DEFAULT_DATA_BUDGET);
  assert.deepEqual(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "950", FLIP_RENTCAST_PER_PERSON: "40" }), { requests: 950, perPerson: 40, windowDays: 31 });
  assert.equal(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "0" }).requests, 0);
  // A setting that is not a whole number is not a budget: the default stands, which is the free plan's.
  assert.equal(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "lots" }).requests, DEFAULT_DATA_BUDGET.requests);
  assert.equal(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "-1" }).requests, DEFAULT_DATA_BUDGET.requests);
  // The code's own budget never costs money on any plan: a larger one is set on the project, on purpose, after the plan is upgraded.
  assert.deepEqual(DEFAULT_DATA_BUDGET, { requests: 40, perPerson: 30, windowDays: 31 });
  assert.ok(DEFAULT_DATA_BUDGET.requests < 50, "the default stays under the free plan's 50 a month");
  // What the site is sized for once the plan is upgraded (the 1,000-a-month one): 900 for everyone, 50 a person.
  assert.deepEqual(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "900", FLIP_RENTCAST_PER_PERSON: "50" }), { requests: 900, perPerson: 50, windowDays: 31 });
});

test("someone with no share of their own is bounded by the whole budget only", async () => {
  assert.deepEqual(withoutPersonShare(BUDGET), { requests: 3, perPerson: 3, windowDays: 31 });
  const store = new MemoryDataStore();
  const row = (userId: string, minute: number) => ({ provider: "rentcast", kind: "property", userId, at: new Date(Date.UTC(2026, 10, 10, 10, minute)) });
  // Ann has a share of 2: her third request is refused as hers.
  for (const minute of [0, 1]) await store.finish(await reserve(store, BUDGET, row("ann", minute)), { status: "billed" });
  await assert.rejects(() => reserve(store, BUDGET, row("ann", 2)), (err: unknown) => err instanceof BudgetExhausted && err.scope === "person");
  // The admin's third goes through (2 of Ann's + 1 = the whole budget of 3), and the next one is refused for everyone.
  await store.finish(await reserve(store, withoutPersonShare(BUDGET), row("boss", 3)), { status: "billed" });
  await assert.rejects(() => reserve(store, withoutPersonShare(BUDGET), row("boss", 4)), (err: unknown) => err instanceof BudgetExhausted && err.scope === "all");
});

test("a kept answer is given back until it expires, and not after", async () => {
  const store = new MemoryDataStore();
  await store.cachePut({ key: "k", provider: "rentcast", payload: "{}", fetchedAt: AT, expiresAt: days(7) });
  assert.deepEqual(await store.cacheGet("k", days(6.9)), { payload: "{}", fetchedAt: AT });
  assert.equal(await store.cacheGet("k", days(7)), null);
  assert.equal(await store.cacheGet("other", AT), null);
});

test("the admins' pool: their lookups count only there, never against the customers' budget, and stop at its ceiling", async () => {
  const store = new MemoryDataStore();
  const admins = ["user_boss", "user_cto"];
  const customers: DataBudget = { ...BUDGET, pool: { name: "customers", admins } };
  const testing: DataBudget = { requests: 4, perPerson: 4, windowDays: 31, pool: { name: "admins", admins } };
  // Customers use up their 3 (a script among them: it counts with the customers).
  await store.finish(await ask(store, "user_ann", AT, customers), { status: "billed" });
  await store.finish(await ask(store, "user_bob", AT, customers), { status: "billed" });
  await store.finish(await ask(store, null, AT, customers), { status: "billed" });
  await assert.rejects(() => ask(store, "user_cid", AT, customers), refused("all"));
  // The admins still have all 4 of theirs, both of them together, with no share of their own …
  for (const who of ["user_boss", "user_cto", "user_boss", "user_boss"]) await store.finish(await ask(store, who, AT, testing), { status: "billed" });
  // … and the fifth is refused as the admins' pool's, saying when one opens up.
  await assert.rejects(() => ask(store, "user_cto", AT, testing), (err) => err instanceof BudgetExhausted && err.scope === "admins" && err.opensAt.toISOString() === days(31).toISOString());
  // Each request is written down under its pool, and each count sees its own.
  assert.deepEqual(store.requests.map((r) => r.pool), ["customers", "customers", "customers", "admins", "admins", "admins", "admins"]);
  assert.deepEqual(await budgetUsed(store, customers, "rentcast", AT), { used: 3, of: 3 });
  assert.deepEqual(await budgetUsed(store, testing, "rentcast", AT), { used: 4, of: 4 });
  assert.deepEqual(await budgetUsed(store, BUDGET, "rentcast", AT), { used: 7, of: 3 });
  // A customer's share is counted among the customers' requests.
  const mine = await store.counted({ provider: "rentcast", since: days(-31), userId: "user_ann", pool: customers.pool });
  assert.deepEqual([mine.all, mine.mine], [3, 1]);
});

test("a request stays in its pool: an admin who is no longer one, or a customer made one, moves nothing", async () => {
  const store = new MemoryDataStore();
  const pools = (admins: string[]) => ({ customers: { ...BUDGET, pool: { name: "customers" as const, admins } }, testing: { requests: 4, perPerson: 4, windowDays: 31, pool: { name: "admins" as const, admins } } });
  const before = pools(["user_boss", "user_cto"]);
  for (let i = 0; i < 4; i++) await store.finish(await ask(store, "user_boss", AT, before.testing), { status: "billed" });
  await store.finish(await ask(store, "user_ann", AT, before.customers), { status: "billed" });
  // user_boss is no longer an admin, and user_ann is made one.
  const after = pools(["user_cto", "user_ann"]);
  assert.deepEqual(await budgetUsed(store, after.customers, "rentcast", AT), { used: 1, of: 3 }, "the former admin's four stay out of the customers' count");
  assert.deepEqual(await budgetUsed(store, after.testing, "rentcast", AT), { used: 4, of: 4 }, "the admins' four still count against the admins' pool");
  await assert.rejects(() => ask(store, "user_cto", AT, after.testing), (err) => err instanceof BudgetExhausted && err.scope === "admins");
  // The admins cannot be read (nobody is one): the person goes into the customers' pool, which still leaves the admins' out.
  const unknown = pools([]);
  assert.deepEqual(await budgetUsed(store, unknown.customers, "rentcast", AT), { used: 1, of: 3 });
});

test("a request from before pools were kept is told by its account: an admin's is the admins', anyone else's the customers'", async () => {
  const store = new MemoryDataStore();
  // Written down before (no pool on the row): two by an admin, one by a customer, one by a script.
  const roomy: DataBudget = { requests: 10, perPerson: 10, windowDays: 31 };
  for (const userId of ["user_boss", "user_boss", "user_ann", null]) await store.finish(await reserve(store, roomy, { provider: "rentcast", kind: "listings", userId, at: AT }), { status: "billed" });
  assert.ok(store.requests.every((r) => r.pool === null));
  const admins = ["user_boss"];
  assert.deepEqual(await budgetUsed(store, { ...BUDGET, pool: { name: "customers", admins } }, "rentcast", AT), { used: 2, of: 3 });
  assert.deepEqual(await budgetUsed(store, { ...BUDGET, pool: { name: "admins", admins } }, "rentcast", AT), { used: 2, of: 3 });
  // The admins not readable: every earlier request counts with the customers (the safe side).
  assert.deepEqual(await budgetUsed(store, { ...BUDGET, pool: { name: "customers", admins: [] } }, "rentcast", AT), { used: 4, of: 3 });
});

test("the admins' pool comes from FLIP_RENTCAST_ADMIN_REQUESTS: 300 unless set, 0 turns it off", async () => {
  const { adminRequestsFromEnv, DEFAULT_ADMIN_REQUESTS } = await import("./budget.ts");
  assert.equal(DEFAULT_ADMIN_REQUESTS, 300);
  assert.equal(adminRequestsFromEnv({}), 300);
  assert.equal(adminRequestsFromEnv({ FLIP_RENTCAST_ADMIN_REQUESTS: "1000" }), 1000);
  assert.equal(adminRequestsFromEnv({ FLIP_RENTCAST_ADMIN_REQUESTS: "0" }), 0);
  assert.equal(adminRequestsFromEnv({ FLIP_RENTCAST_ADMIN_REQUESTS: "lots" }), 300);
});

test("a subscriber's share of the lookups: more than anyone's, never more than everyone's budget, never less than the share everyone has", async () => {
  const site = { requests: 900, perPerson: 50, windowDays: 31 };
  assert.deepEqual(subscriberShare(site, 300), { requests: 900, perPerson: 300, windowDays: 31 });
  // The whole budget at most; a number below the common share (or nonsense) leaves the common share.
  assert.deepEqual([subscriberShare(site, 5_000).perPerson, subscriberShare(site, 20).perPerson, subscriberShare(site, 0).perPerson, subscriberShare(site, -4).perPerson, subscriberShare(site, 300.9).perPerson], [900, 50, 50, 50, 300]);
  assert.equal(subscriberShare({ requests: 40, perPerson: 30, windowDays: 31 }, 300).perPerson, 40);
  // Whose pool it counts in is kept.
  const pool = { name: "customers" as const, admins: ["boss"] };
  assert.deepEqual(subscriberShare({ ...site, pool }, 300).pool, pool);
  // In use: someone on the common share of 2 is refused a third lookup as theirs; a subscriber with 3 of the 3 is not.
  const store = new MemoryDataStore();
  const row = (userId: string, minute: number) => ({ provider: "rentcast", kind: "property", userId, at: new Date(Date.UTC(2026, 10, 10, 10, minute)) });
  for (const minute of [0, 1]) await store.finish(await reserve(store, subscriberShare(BUDGET, 3), row("sub", minute)), { status: "billed" });
  await store.finish(await reserve(store, subscriberShare(BUDGET, 3), row("sub", 2)), { status: "billed" });
  await assert.rejects(() => reserve(store, subscriberShare(BUDGET, 3), row("sub", 3)), (err: unknown) => err instanceof BudgetExhausted);
});
