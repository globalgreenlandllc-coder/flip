import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { DealRowData } from "./deal-row.ts";

/**
 * Writing a deal's row against a real Postgres (lib/api/deal-row.ts). Opt-in: it writes rows, so it runs only when
 * FLIP_TEST_DATABASE_URL names a database on this machine that already has the migrations applied.
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;
const skip = !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false;

const rowOf = (resultId: string): DealRowData => ({ title: "1 Test Way", source: null, askingPrice: 300_000, verdict: "TIGHT", arv: 420_000, maxOffer: 290_000, profit: 20_000, provider: "synthetic", payload: JSON.stringify({ provider: "synthetic", resultId }) });

test("a free report's deal, its free analysis marked used and its run marked ok are written together, or none of them; one result is one deal", { skip }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { keepDealRow } = await import("./deal-row.ts");
  const { db } = await import("../db.ts");
  const who = `dealrow_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    const full = "You have 100 saved deals.";
    // A run on the free analysis, in flight: its hold is "reserved", the run "started".
    const run = await db.usageRun.create({ data: { userId: who, kind: "analyze", status: "started" } });
    await db.freeAnalysisUse.create({ data: { runId: run.id, userId: who, at: run.createdAt } });
    const r1 = randomUUID();
    const kept = await keepDealRow(db, { userId: who, row: { ...rowOf(r1), coverUrl: "https://photos.example/1.jpg" }, resultId: r1, maxDeals: 100, full, freeRun: run.id });
    assert.equal(kept.ok && kept.existed, false);
    // The card's photo is kept in its own column, and a new deal starts at Saved deals.
    const row = await db.deal.findUniqueOrThrow({ where: { id: kept.ok ? kept.id : "" }, select: { coverUrl: true, stage: true, stageVersion: true } });
    assert.deepEqual(row, { coverUrl: "https://photos.example/1.jpg", stage: "saved", stageVersion: 0 });
    // All three at once: the deal, the free analysis used, the run ok. Nothing waits on the run's own end any more.
    const after = await db.usageRun.findUniqueOrThrow({ where: { id: run.id }, include: { freeUse: true } });
    assert.deepEqual([after.status, after.freeUse?.status, await db.deal.count({ where: { userId: who } })], ["ok", "used", 1]);

    // The same result saved again (a Save pressed in a tab left open, a second press): that deal, not a second one.
    const again = await keepDealRow(db, { userId: who, row: rowOf(r1), resultId: r1, maxDeals: 100, full });
    assert.deepEqual(again, { ok: true, id: kept.ok ? kept.id : "", existed: true });
    // …at the same moment too: one deal.
    const r2 = randomUUID();
    const both = await Promise.all([keepDealRow(db, { userId: who, row: rowOf(r2), resultId: r2, maxDeals: 100, full }), keepDealRow(db, { userId: who, row: rowOf(r2), resultId: r2, maxDeals: 100, full })]);
    assert.equal(new Set(both.map((b) => (b.ok ? b.id : ""))).size, 1);
    assert.equal(await db.deal.count({ where: { userId: who } }), 2);

    // The free analysis is no longer held for its run (its hold ran out and was cleared): nothing is written. No deal, the
    // run is not marked ok; the run then ends without a result and the free analysis stays the person's.
    const late = await db.usageRun.create({ data: { userId: who, kind: "analyze", status: "started" } });
    const r3 = randomUUID();
    const gone = await keepDealRow(db, { userId: who, row: rowOf(r3), resultId: r3, maxDeals: 100, full, freeRun: late.id });
    assert.deepEqual(gone, { ok: false, error: "" });
    assert.equal(await db.deal.count({ where: { userId: who, payload: { contains: r3 } } }), 0);
    assert.equal((await db.usageRun.findUniqueOrThrow({ where: { id: late.id } })).status, "started");

    // At the most an account keeps: refused in words, nothing written, and the free analysis not used.
    const run4 = await db.usageRun.create({ data: { userId: who, kind: "analyze", status: "started" } });
    await db.freeAnalysisUse.create({ data: { runId: run4.id, userId: who, at: run4.createdAt } });
    const r4 = randomUUID();
    const atLimit = await keepDealRow(db, { userId: who, row: rowOf(r4), resultId: r4, maxDeals: 2, full, freeRun: run4.id });
    assert.deepEqual(atLimit, { ok: false, error: full });
    const held = await db.usageRun.findUniqueOrThrow({ where: { id: run4.id }, include: { freeUse: true } });
    assert.deepEqual([held.status, held.freeUse?.status, await db.deal.count({ where: { userId: who } })], ["started", "reserved", 2]);
  } finally {
    await db.deal.deleteMany({ where: { userId: who } });
    await db.usageRun.deleteMany({ where: { userId: who } });
    await db.$disconnect();
  }
});
