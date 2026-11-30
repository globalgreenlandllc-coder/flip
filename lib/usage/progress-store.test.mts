import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * Home's reads (progress-store.ts), against a real Postgres: the scenarios of a person's deals, and the steps. Opt-in:
 * it writes rows, so it runs only when FLIP_TEST_DATABASE_URL names a database on this machine that already has the
 * migrations applied:
 *
 *   FLIP_TEST_DATABASE_URL=postgresql://flip@127.0.0.1:54329/flip_stand npm test
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;
const skip = !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false;

test("the scenarios: payloads with a NUL or half an emoji in them are passed over, one bad row never blanks the rest, and the others are still read", { skip }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const store = await import("./progress-store.ts");
  const { db } = await import("../db.ts");
  const user = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const row = (id: string, payload: unknown, at: number) => ({ id: `${user}_${id}`, userId: user, title: id, askingPrice: 1, verdict: "GO", arv: 1, maxOffer: 1, profit: 1, payload: typeof payload === "string" ? payload : JSON.stringify(payload), createdAt: new Date(Date.UTC(2026, 0, 1) + at * 60_000) });
  const scenario = (review: boolean, verdict: string) => ({ v: 2, inputs: {}, advisor: { reviewOpen: review }, snapshot: { verdict }, savedAt: "2026-11-30T00:00:00Z" });
  try {
    await db.deal.createMany({
      data: [
        row("plain", { report: {} }, 1),
        row("review", { report: {}, scenario: scenario(true, "GO") }, 2),
        row("check", { report: {}, scenario: scenario(false, "CHECK FIRST") }, 3),
        // A scraped description with a NUL in it: JSON.stringify writes it as \u0000, which jsonb cannot hold.
        row("nul", { report: {}, listing: { description: "Roof 2019\u0000 new" }, scenario: scenario(true, "GO") }, 4),
        // A deal that only mentions the word in its text, with no scenario object: not a scenario.
        row("word", { report: {}, listing: { description: 'says "scenario" in passing' } }, 5),
        // A title cut through an emoji before titles were cut on a character's edge: JSON.stringify writes the half
        // left as \ud83c, which jsonb cannot hold either.
        row("half", { report: {}, listing: { title: "Sunny 🏡 home".slice(0, 7) }, scenario: scenario(true, "GO") }, 6),
        // A backslash in the text followed by "ud83d" is only letters: read as usual.
        row("slash", { report: {}, listing: { description: "C:\\ud83d is a path" }, scenario: scenario(false, "GO") }, 7),
      ],
    });
    const ids = ["plain", "review", "check", "nul", "word", "half", "slash"].map((i) => `${user}_${i}`);
    assert.ok(JSON.stringify({ d: "\u0000" }).includes("\\u0000"));
    assert.ok(JSON.stringify("Sunny 🏡 home".slice(0, 7)).includes("\\ud83c"));
    const facts = await store.scenarioFacts(user, ids);
    // The NUL one is passed over; it does not take the others with it (it used to fail the whole question).
    assert.deepEqual(
      Object.fromEntries([...facts].map(([id, f]) => [id.slice(user.length + 1), f])),
      { review: { scenario: true, reviewOpen: true, verdict: "GO" }, check: { scenario: true, reviewOpen: false, verdict: "CHECK FIRST" }, slash: { scenario: true, reviewOpen: false, verdict: "GO" } },
    );
    // A payload the database cannot parse that the pattern does not know of (here: a broken one, which no app write
    // makes): the question is asked again deal by deal, and only that deal says nothing.
    await db.$executeRaw`insert into "Deal" (id, "userId", title, "askingPrice", verdict, arv, "maxOffer", profit, payload, "createdAt") values (${`${user}_broken`}, ${user}, 'broken', 1, 'GO', 1, 1, 1, ${'{"scenario":{ not json'}, now())`;
    const after = await store.scenarioFacts(user, [...ids, `${user}_broken`]);
    assert.deepEqual([...after.keys()].map((id) => id.slice(user.length + 1)).sort(), ["check", "review", "slash"]);
    // Only the deals asked about, and only this person's.
    assert.deepEqual([...(await store.scenarioFacts(user, [`${user}_check`])).keys()], [`${user}_check`]);
    assert.equal((await store.scenarioFacts(`${user}_other`, ids)).size, 0);
    assert.equal((await store.scenarioFacts(user, [])).size, 0);
    // A deal past any "latest 40" is found when it is asked about (the review: a best deal older than that lost its badge).
    await db.deal.createMany({ data: Array.from({ length: 45 }, (_, i) => row(`later${i}`, { report: {} }, 100 + i)) });
    assert.equal((await store.scenarioFacts(user, [...Array.from({ length: 45 }, (_, i) => `${user}_later${i}`), `${user}_review`])).get(`${user}_review`)?.reviewOpen, true);
  } finally {
    await db.deal.deleteMany({ where: { userId: user } });
    await db.$disconnect();
  }
});

test("the first step: a search noted when answered; before the note was kept, a lookup for homes for sale the provider answered", { skip }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const store = await import("./progress-store.ts");
  const { db } = await import("../db.ts");
  const user = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    assert.equal((await store.readDone(user, 0)).searched, false);
    // A lookup that failed, or one for another kind of question: not a search answered.
    await db.dataRequest.createMany({ data: [{ provider: "rentcast", kind: "listings", userId: user, status: "free", httpStatus: 500 }, { provider: "rentcast", kind: "property", userId: user, status: "billed", httpStatus: 200 }] });
    assert.equal((await store.readDone(user, 0)).searched, false);
    // A lookup for homes for sale that the provider answered (a search made before the note was kept).
    await db.dataRequest.create({ data: { provider: "rentcast", kind: "listings", userId: user, status: "billed", httpStatus: 200, results: 0 } });
    assert.equal((await store.readDone(user, 0)).searched, true);
    // The note alone, for another person.
    const other = `${user}_b`;
    await store.noteSearched(other);
    assert.deepEqual(await store.readDone(other, 2), { searched: true, analysed: false, pictured: false, saved: 2 });
  } finally {
    await db.dataRequest.deleteMany({ where: { userId: { startsWith: user } } });
    await db.dataCache.deleteMany({ where: { key: { startsWith: `home:searched:${user}` } } });
    await db.$disconnect();
  }
});
