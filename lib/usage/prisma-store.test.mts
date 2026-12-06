import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LIMITS, FIRST_HOLD_MINUTES, STARTED_COUNTS_FOR_MINUTES, admit, dayStart, monthStart, usageSummary, type UsageStore } from "./limits.ts";

/**
 * The same counting rules, against a real Postgres. Opt-in: it writes rows, so
 * it runs only when FLIP_TEST_DATABASE_URL names a database on this machine
 * that already has the migrations applied:
 *
 *   FLIP_TEST_DATABASE_URL=postgresql://flip@127.0.0.1:54329/flip_stand npm test
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;

test("the database store counts the way the rules say", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaUsageStore: store } = (await import("./prisma-store.ts")) as { prismaUsageStore: UsageStore };
  const { db } = await import("../db.ts");
  try {
    const who = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const other = `${who}_other`;
    const at = new Date();
    const limits = { ...DEFAULT_LIMITS, monthlyAnalyses: 3, analysesPerWindow: 99, quickPerWindow: 2, dailyAnalysesAll: 1_000_000 };
    const query = (userId: string, kind: "analyze" | "quick") => ({ userId, kind, monthStart: monthStart(at), windowStart: new Date(at.getTime() - 600_000), dayStart: dayStart(at), startedSince: new Date(at.getTime() - STARTED_COUNTS_FOR_MINUTES * 60_000) });
    const before = await store.counts(query(who, "analyze"));
    assert.equal(before.month, 0);

    // One finished, one that never reached the AI, one whose answer was unusable, one in flight.
    const finished = await admit(store, limits, { userId: who, kind: "analyze", source: "zillow.com", at });
    assert.equal(finished.ok, true);
    if (finished.ok) await store.finish(finished.runId, { status: "ok", photos: 12, model: "claude-test", inputTokens: 21_000, outputTokens: 1_800, ms: 41_234.6 });
    const free = await admit(store, limits, { userId: who, kind: "analyze", at });
    if (free.ok) await store.finish(free.runId, { status: "free", ms: 300, why: "blocked-not-found" });
    // Why a run gave no result is kept with it (2026-12-05); a run that worked keeps none.
    if (free.ok) assert.equal((await db.usageRun.findUnique({ where: { id: free.runId }, select: { why: true } }))?.why, "blocked-not-found");
    if (finished.ok) assert.equal((await db.usageRun.findUnique({ where: { id: finished.runId }, select: { why: true } }))?.why, null);
    const failed = await admit(store, limits, { userId: who, kind: "analyze", at });
    if (failed.ok) await store.finish(failed.runId, { status: "failed", photos: 4 });
    const inFlight = await admit(store, limits, { userId: who, kind: "analyze", at });
    assert.equal(inFlight.ok, true);
    // Since 2026-12-01 only a result (or a run in flight) uses the allowance: the failed one is RenoFlip's cost.
    assert.equal(inFlight.usage.used, 2);
    const inFlight2 = await admit(store, limits, { userId: who, kind: "analyze", at });
    assert.equal(inFlight2.ok && inFlight2.usage.used, 3);

    // The allowance is used up: ok and two in flight; the free and the failed ones did not count.
    const over = await admit(store, limits, { userId: who, kind: "analyze", at });
    assert.equal(over.ok, false);
    assert.equal(!over.ok && over.reason, "monthly");
    assert.deepEqual(await usageSummary(store, limits, who, at), { used: 3, limit: 3, resetsOn: over.usage.resetsOn });

    const after = await store.counts(query(who, "analyze"));
    assert.equal(after.month, 3);
    // In the window: ok + free + failed + two started, of which four cost RenoFlip money. The turned-away one left no row.
    assert.equal(after.windowAll, 5);
    assert.equal(after.windowPaid, 4);
    // Everyone's day went up by exactly the ones that cost money (the failed one included).
    assert.equal(after.dayAll - before.dayAll, 4);
    assert.equal(await db.usageRun.count({ where: { userId: who } }), 5);

    // The runs still "started" stop counting once no run could still be going.
    const muchLater = new Date(at.getTime() + (STARTED_COUNTS_FOR_MINUTES + 1) * 60_000);
    assert.equal((await usageSummary(store, limits, who, muchLater)).used, 1);

    // What was written down for the finished run.
    const row = await db.usageRun.findFirstOrThrow({ where: { userId: who, status: "ok" } });
    assert.deepEqual(
      { kind: row.kind, source: row.source, photos: row.photos, model: row.model, inputTokens: row.inputTokens, outputTokens: row.outputTokens, ms: row.ms },
      { kind: "analyze", source: "zillow.com", photos: 12, model: "claude-test", inputTokens: 21_000, outputTokens: 1_800, ms: 41_235 },
    );

    // Another person is untouched, and Quick Numbers keeps its own count.
    assert.equal((await usageSummary(store, limits, other, at)).used, 0);
    assert.equal((await admit(store, limits, { userId: who, kind: "quick", at })).ok, true);
    assert.equal((await admit(store, limits, { userId: who, kind: "quick", at })).ok, true);
    const quick = await admit(store, limits, { userId: who, kind: "quick", at });
    assert.equal(!quick.ok && quick.reason, "window");
    assert.equal((await store.counts(query(who, "analyze"))).month, 3);

    await db.usageRun.deleteMany({ where: { userId: { in: [who, other] } } });
  } finally {
    await db.$disconnect();
  }
});

test("the database store's free first analysis (2026-12-01): taken once however many tabs ask, kept with a result, given back otherwise, and gone with its run", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaUsageStore: store } = (await import("./prisma-store.ts")) as { prismaUsageStore: UsageStore };
  const { db } = await import("../db.ts");
  try {
    const who = `first_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const at = new Date();
    const noPlan = { ...DEFAULT_LIMITS, monthlyAnalyses: 0, first: 1, analysesPerWindow: 99, attemptsPerWindow: 99, dailyAnalysesAll: 1_000_000 };
    // Eight tabs at once: one gets the free analysis; the others are turned away and leave no run behind.
    const gates = await Promise.all(Array.from({ length: 8 }, () => admit(store, noPlan, { userId: who, kind: "analyze", at })));
    const winners = gates.filter((g) => g.ok);
    assert.equal(winners.length, 1);
    assert.equal(await db.freeAnalysisUse.count({ where: { userId: who } }), 1);
    assert.equal(await db.usageRun.count({ where: { userId: who } }), 1);
    // It fails: the free analysis comes back (the row is gone, the run stays as a record of RenoFlip's cost).
    const won = winners[0];
    if (won.ok) await store.finish(won.runId, { status: "failed" });
    assert.equal(await db.freeAnalysisUse.count({ where: { userId: who } }), 0);
    assert.deepEqual((await usageSummary(store, noPlan, who, at)).first, { allowance: 1, used: 0 });
    // The next one gives a result: kept, "used", for life.
    const ok = await admit(store, noPlan, { userId: who, kind: "analyze", at });
    assert.equal(ok.ok && ok.usage.usedFirst, true);
    if (ok.ok) await store.finish(ok.runId, { status: "ok" });
    const row = await db.freeAnalysisUse.findFirstOrThrow({ where: { userId: who } });
    assert.equal(row.status, "used");
    assert.ok(row.usedAt);
    assert.equal((await admit(store, noPlan, { userId: who, kind: "analyze", at: new Date(at.getTime() + 40 * 86_400_000) })).ok, false);
    // A run taken off the record takes its free analysis with it (onDelete: Cascade).
    const other = `${who}_b`;
    const held = await admit(store, noPlan, { userId: other, kind: "analyze", at });
    assert.equal(held.ok, true);
    if (held.ok) await store.discard(held.runId);
    assert.equal(await db.freeAnalysisUse.count({ where: { userId: other } }), 0);
    await db.usageRun.deleteMany({ where: { userId: { in: [who, other] } } });
    assert.equal(await db.freeAnalysisUse.count({ where: { userId: { in: [who, other] } } }), 0);
  } finally {
    await db.$disconnect();
  }
});

test("the database store (review of 2026-12-01): a run's end and its free analysis in one transaction; a hold whose run gave a result is used and never cleared; only free analyses on record count, the page and Analyze agreeing; a hold lasts 3 minutes", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { prismaUsageStore: store } = (await import("./prisma-store.ts")) as { prismaUsageStore: UsageStore };
  const { db } = await import("../db.ts");
  const base = `hold_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const people = ["a", "b", "c", "d"].map((x) => `${base}_${x}`);
  const [ann, bob, cy, dee] = people;
  try {
    const at = new Date();
    const plus = (s: number) => new Date(at.getTime() + s * 1000);
    const noPlan = { ...DEFAULT_LIMITS, monthlyAnalyses: 0, first: 1, analysesPerWindow: 99, attemptsPerWindow: 99, dailyAnalysesAll: 1_000_000 };

    // The end of a run: its status and its free analysis' are written together.
    const g = await admit(store, noPlan, { userId: ann, kind: "analyze", at });
    assert.equal(g.ok, true);
    if (g.ok) await store.finish(g.runId, { status: "ok", ms: 1_000 });
    const done = await db.usageRun.findFirstOrThrow({ where: { userId: ann }, include: { freeUse: true } });
    assert.deepEqual([done.status, done.freeUse?.status], ["ok", "used"]);
    // A finish that cannot be written writes nothing (a run that is not there: the transaction is refused whole).
    await assert.rejects(store.finish("no-such-run", { status: "ok" }));

    // A hold whose run is recorded "ok" but still marked "reserved" (as if its second write were lost): used, and kept
    // however old it gets; the person is not given a second free analysis.
    const h = await admit(store, noPlan, { userId: bob, kind: "analyze", at });
    assert.equal(h.ok, true);
    if (h.ok) await db.usageRun.update({ where: { id: h.runId }, data: { status: "ok" } });
    const later = plus(FIRST_HOLD_MINUTES * 60 + 60);
    assert.deepEqual((await usageSummary(store, noPlan, bob, later)).first, { allowance: 1, used: 1 });
    const again = await admit(store, noPlan, { userId: bob, kind: "analyze", at: later });
    assert.equal(!again.ok && again.reason, "monthly");
    assert.deepEqual(await db.freeAnalysisUse.findMany({ where: { userId: bob }, select: { runId: true, status: true } }), [{ runId: h.ok ? h.runId : "", status: "reserved" }]);

    // A result that took no free analysis (a run on a plan, or a single analysis bought): only the free analyses on record
    // count. The page says "available", and Analyze runs on it (the reviewer's case: a plan run, the plan ended).
    await db.usageRun.create({ data: { userId: cy, kind: "analyze", status: "ok", createdAt: new Date(at.getTime() - 3 * 86_400_000) } });
    assert.deepEqual((await usageSummary(store, noPlan, cy, at)).first, { allowance: 1, used: 0 });
    const cyGate = await admit(store, noPlan, { userId: cy, kind: "analyze", at });
    assert.equal(cyGate.ok && cyGate.usage.usedFirst, true);
    assert.deepEqual((await db.freeAnalysisUse.findMany({ where: { userId: cy }, select: { runId: true } })).map((r) => r.runId), [cyGate.ok ? cyGate.runId : ""]);

    // A run still going holds it: another tab is told it is running. One that died lets go after FIRST_HOLD_MINUTES.
    const first = await admit(store, noPlan, { userId: dee, kind: "analyze", at });
    assert.equal(first.ok, true);
    const tab = await admit(store, noPlan, { userId: dee, kind: "analyze", at: plus(60) });
    assert.equal(!tab.ok && tab.reason, "running");
    const after = await admit(store, noPlan, { userId: dee, kind: "analyze", at: plus(FIRST_HOLD_MINUTES * 60 + 1) });
    assert.equal(after.ok && after.usage.usedFirst, true);
    assert.deepEqual((await db.freeAnalysisUse.findMany({ where: { userId: dee }, select: { runId: true } })).map((r) => r.runId), [after.ok ? after.runId : ""]);
  } finally {
    await db.usageRun.deleteMany({ where: { userId: { in: people } } });
    await db.$disconnect();
  }
});
