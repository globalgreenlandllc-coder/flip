/**
 * Contact us over the API: a signed-in person's message becomes a ticket of their own; what the browser sends with it
 * is read as a stranger's; a second send is the same ticket; the limits hold; and nothing an admin sees of a ticket
 * (how it was sorted, the AI reading, the note, the details) ever goes back to the person.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSupportHandlers, myTicket, type SupportDeps } from "./support.ts";
import { MemorySupportStore, type TicketRow } from "../support/store.ts";
import { parseContext, type AccountContext } from "../support/context.ts";
import { LIMITS } from "../support/ticket.ts";

const NOW = new Date("2026-12-03T20:00:00Z");
const ACCOUNT: AccountContext = { device: "computer", browser: "Chrome", plan: "free", credits: null, runs: [] };

function setup({ user, accountIs, ...over }: Partial<SupportDeps> & { user?: string | null; accountIs?: AccountContext } = {}) {
  const store = new MemorySupportStore();
  const kept: TicketRow[] = [];
  let clock = NOW.getTime();
  const state = { user: user === undefined ? "user_dana" : user };
  const handlers = createSupportHandlers({
    userId: async () => state.user,
    store,
    account: async () => accountIs ?? ACCOUNT,
    afterKept: (t) => void kept.push(t),
    now: () => new Date(clock),
    ...over,
  });
  const post = (body: unknown, raw = false) => handlers.POST(new Request("https://www.renoflip.app/api/v1/support", { method: "POST", body: raw ? String(body) : JSON.stringify(body), headers: { "user-agent": "test" } }));
  return { store, kept, handlers, post, state, tick: (ms: number) => void (clock += ms) };
}
const said = async (res: Response) => (await res.json()) as { ticket?: Record<string, unknown>; same?: boolean; error?: string; field?: string; seen?: number };
const MESSAGE = "The analysis stops at the photos every time.";

test("signed out: 401, and nothing is kept", async () => {
  const s = setup({ user: null });
  const res = await s.post({ kind: "problem", message: MESSAGE });
  assert.equal(res.status, 401);
  assert.equal(s.store.rows.length, 0);
  assert.equal((await s.handlers.SEEN()).status, 401);
});

test("a message becomes a ticket of the session's person, sorted by the rules, and the reading is started once", async () => {
  const s = setup();
  const res = await s.post({ kind: "problem", message: `  ${MESSAGE}  `, userId: "user_someone_else", status: "done", urgency: "low", id: 999 });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const { ticket } = await said(res);
  assert.deepEqual(ticket, { id: 1, number: "#1", createdAt: NOW.toISOString(), kind: "problem", message: MESSAGE, status: "Received", answer: null, answeredAt: null, unseen: false });
  const row = s.store.rows[0];
  assert.equal(row.userId, "user_dana");
  assert.equal(row.status, "new");
  assert.equal(row.urgency, "normal");
  assert.deepEqual(s.kept.map((t) => t.id), [1]);
});

test("what the person gets back never has how it was sorted, the reading, the note or the details", async () => {
  const s = setup();
  await s.post({ kind: "billing", message: MESSAGE });
  const row = { ...s.store.rows[0], reading: '{"summary":"x"}', note: "careful with this one", answer: "We refunded it.", answeredAt: NOW, answeredBy: "user_admin", answeredName: "Owner", status: "done" };
  const mine = myTicket(row);
  assert.deepEqual(Object.keys(mine).sort(), ["answer", "answeredAt", "createdAt", "id", "kind", "message", "number", "status", "unseen"]);
  assert.equal(mine.status, "Answered");
  assert.equal(mine.unseen, true);
  assert.equal(myTicket({ ...row, answer: null, answeredAt: null, status: "open" }).status, "We are looking at it");
  assert.equal(myTicket({ ...row, answer: null, answeredAt: null, status: "done" }).status, "Closed");
  assert.equal(myTicket({ ...row, answer: null, status: "odd", kind: "odd" }).kind, null);
});

test("what is wrong with a message is said with its field, and nothing is kept", async () => {
  const s = setup();
  for (const [body, field] of [[{ message: MESSAGE }, "kind"], [{ kind: "nope", message: MESSAGE }, "kind"], [{ kind: "idea", message: "short" }, "message"], [{ kind: "idea", message: "x".repeat(4_001) }, "message"]] as const) {
    const res = await s.post(body);
    assert.equal(res.status, 400);
    assert.equal((await said(res)).field, field);
  }
  assert.equal((await s.post("not json", true)).status, 400);
  assert.equal((await s.post({ kind: "idea", message: "x".repeat(50_000) })).status, 400);
  assert.equal(s.store.rows.length, 0);
  assert.equal(s.kept.length, 0);
});

test("the details the browser sends are read as a stranger's, and the server's own are added", async () => {
  const s = setup({ accountIs: { device: "phone", browser: "Safari", plan: "plan", credits: 1, runs: [{ at: new Date(NOW.getTime() - 3_600_000).toISOString(), kind: "analyze", status: "free" }] } });
  const t = NOW.getTime();
  await s.post({
    kind: "problem",
    message: MESSAGE,
    context: { page: "/app/analyze?link=https://listing.invalid/1", screen: "390×844", plan: "admin", device: "spoofed", trouble: [{ at: t - 60_000, what: "request", path: "/api/v1/analyze?x=1", status: 500, text: "never kept" }, { at: t - 9e9, what: "request", path: "/api/v1/old", status: 500 }, { what: "junk" }] },
  });
  const row = s.store.rows[0];
  assert.deepEqual(parseContext(row.context), {
    page: "/app/analyze",
    screen: "390×844",
    trouble: [{ at: t - 60_000, what: "request", path: "/api/v1/analyze", status: 500, text: null }],
    device: "phone",
    browser: "Safari",
    plan: "plan",
    credits: 1,
    runs: [{ at: new Date(t - 3_600_000).toISOString(), kind: "analyze", status: "free" }],
  });
  // The app saw a 500 and the person pays: urgent before anyone reads it.
  assert.equal(row.urgency, "high");
});

test("with 'send these details' unticked, nothing from the browser is kept", async () => {
  const s = setup();
  await s.post({ kind: "problem", message: MESSAGE, details: false, context: { page: "/app/find", screen: "390×844", trouble: [{ at: NOW.getTime(), what: "crash", path: "/app/find", text: "x" }] } });
  const context = parseContext(s.store.rows[0].context);
  assert.equal(context.page, null);
  assert.equal(context.screen, null);
  assert.deepEqual(context.trouble, []);
  assert.equal(context.browser, "Chrome");
  assert.equal(s.store.rows[0].urgency, "normal");
});

test("the same words sent again within ten minutes are the same ticket; after that, or changed, a new one", async () => {
  const s = setup();
  assert.equal((await s.post({ kind: "problem", message: MESSAGE })).status, 201);
  s.tick(30_000);
  const again = await s.post({ kind: "problem", message: MESSAGE });
  assert.equal(again.status, 200);
  const body = await said(again);
  assert.equal(body.same, true);
  assert.equal(body.ticket?.id, 1);
  assert.equal(s.store.rows.length, 1);
  assert.equal(s.kept.length, 1);
  assert.equal((await s.post({ kind: "problem", message: `${MESSAGE} Again.` })).status, 201);
  s.tick(11 * 60_000);
  assert.equal((await s.post({ kind: "problem", message: `${MESSAGE} Again.` })).status, 201);
  assert.equal(s.store.rows.length, 3);
});

test("the limits: a few an hour for one person, said in words; another person is not held by them", async () => {
  const s = setup();
  for (let i = 0; i < LIMITS.hour; i++) assert.equal((await s.post({ kind: "idea", message: `Idea number ${i} for RenoFlip.` })).status, 201);
  const over = await s.post({ kind: "idea", message: "One more idea for RenoFlip." });
  assert.equal(over.status, 429);
  assert.match((await said(over)).error ?? "", /last hour/);
  assert.equal(s.store.rows.length, LIMITS.hour);
  s.state.user = "user_eli";
  assert.equal((await s.post({ kind: "idea", message: "One more idea for RenoFlip." })).status, 201);
  s.state.user = "user_dana";
  s.tick(61 * 60_000);
  assert.equal((await s.post({ kind: "idea", message: "One more idea for RenoFlip." })).status, 201);
});

test("a database that is down: the person is told in words, with nothing of the error", async () => {
  const s = setup();
  s.store.down = true;
  const res = await s.post({ kind: "problem", message: MESSAGE });
  assert.equal(res.status, 500);
  const { error } = await said(res);
  assert.match(error ?? "", /could not be sent on our side/);
  assert.ok(!/database|test/i.test(error ?? ""));
  assert.equal((await s.handlers.SEEN()).status, 500);
});

test("a reading that cannot be started does not lose the ticket", async () => {
  const s = setup({
    afterKept: () => {
      throw new Error("no room for it");
    },
  });
  const res = await s.post({ kind: "problem", message: MESSAGE });
  assert.equal(res.status, 201);
  assert.equal(s.store.rows.length, 1);
});

test("seeing the answers marks the person's own, and only theirs", async () => {
  const s = setup();
  await s.post({ kind: "question", message: "How is the profit worked out?" });
  s.state.user = "user_eli";
  await s.post({ kind: "question", message: "Where do the sold prices come from?" });
  await s.store.saveAnswer(1, { answer: "From your numbers.", by: "user_admin", name: "Owner", at: NOW, status: "done" });
  await s.store.saveAnswer(2, { answer: "From public records.", by: "user_admin", name: "Owner", at: NOW, status: "done" });
  assert.equal(await s.store.unseenAnswers("user_eli"), 1);
  assert.deepEqual(await said(await s.handlers.SEEN()), { seen: 1 });
  assert.equal(await s.store.unseenAnswers("user_eli"), 0);
  assert.equal(await s.store.unseenAnswers("user_dana"), 1);
  assert.deepEqual(await said(await s.handlers.SEEN()), { seen: 0 });
  // The same answer saved again (the ticket reopened and closed with what it had) is not a new one: only the state changes.
  const later = new Date(NOW.getTime() + 3_600_000);
  const reopened = await s.store.saveAnswer(2, { answer: "From public records.", by: "user_other_admin", name: "Other", at: later, status: "open" });
  assert.equal(reopened?.status, "open");
  assert.equal(reopened?.answeredBy, "user_admin");
  assert.equal(reopened?.answeredAt?.getTime(), NOW.getTime());
  assert.equal(await s.store.unseenAnswers("user_eli"), 0);
  // A new answer to the same ticket waits to be seen again.
  await s.store.saveAnswer(2, { answer: "From public records, and the listing.", by: "user_admin", name: "Owner", at: NOW, status: "done" });
  assert.equal(await s.store.unseenAnswers("user_eli"), 1);
});

test("the admins' list of what waits is never cut off at the longest waiting", async () => {
  const s = setup();
  for (let i = 0; i < 4; i++) {
    s.state.user = `user_${i}`;
    await s.post({ kind: "question", message: `Question number ${i} about RenoFlip?` });
    s.tick(60_000);
  }
  await s.store.setStatus(2, "done");
  assert.deepEqual((await s.store.list("needs", 2)).map((r) => r.id), [1, 3]);
  assert.deepEqual((await s.store.list("all", 2)).map((r) => r.id), [4, 3]);
  assert.deepEqual((await s.store.list("done", 5)).map((r) => r.id), [2]);
  assert.equal(await s.store.waiting(), 3);
});
