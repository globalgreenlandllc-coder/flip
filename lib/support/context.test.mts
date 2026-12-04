/** Contact us: what goes with a message. What a browser sends is read as a stranger's; what is kept reads back safely. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_CLIENT, TROUBLE_KEEP_MS, TROUBLE_MAX, before, contextLines, parseContext, pathOnly, planWords, readClientContext, runWords, scrubError, ticketContext, troubleWords, urgencySigns, type TicketContext } from "./context.ts";

const NOW = new Date("2026-12-03T20:00:00Z");
const T = NOW.getTime();
const MIN = 60_000;

test("a page is kept as its path alone: no query string, no other site", () => {
  assert.equal(pathOnly("/app/find?zip=98000&x=1#top"), "/app/find");
  assert.equal(pathOnly("/app/deals/abc123"), "/app/deals/abc123");
  assert.equal(pathOnly("//evil.example/app"), null);
  assert.equal(pathOnly("https://evil.example/app"), null);
  assert.equal(pathOnly("app"), null);
  assert.equal(pathOnly(5), null);
  assert.equal(pathOnly(`/app/${"x".repeat(400)}`)?.length, 160);
  assert.equal(pathOnly("/app/a\nb"), "/app/a b");
});

test("what the browser sends is read as a stranger's: only the right shapes, cut to size", () => {
  assert.deepEqual(readClientContext(null, NOW), EMPTY_CLIENT);
  assert.deepEqual(readClientContext("x", NOW), EMPTY_CLIENT);
  assert.deepEqual(readClientContext([], NOW), EMPTY_CLIENT);
  const read = readClientContext(
    {
      page: "/app/analyze?link=https://listing.invalid/home/1",
      screen: "1440×900",
      extra: "ignored",
      trouble: [
        { at: T - 2 * MIN, what: "request", path: "/api/v1/analyze?secret=1", status: 500, text: "a body that is never kept" },
        { at: T - MIN, what: "error", path: "/app/analyze", status: 500, text: `Cannot read properties\nof undefined ${"x".repeat(400)}` },
        { at: T - MIN, what: "nonsense", path: "/app" },
        { at: "yesterday", what: "request", path: "/api/v1/x", status: 500 },
        { at: T - TROUBLE_KEEP_MS - 1, what: "request", path: "/api/v1/old", status: 500 },
        { at: T + 3_600_000, what: "request", path: "/api/v1/future", status: 500 },
        { at: T - 30_000, what: "request", path: "https://evil.example/x", status: 9999 },
        null,
        "x",
      ],
    },
    NOW,
  );
  assert.equal(read.page, "/app/analyze");
  assert.equal(read.screen, "1440×900");
  assert.equal(read.trouble.length, 3);
  assert.deepEqual(read.trouble[0], { at: T - 2 * MIN, what: "request", path: "/api/v1/analyze", status: 500, text: null });
  assert.equal(read.trouble[1].what, "error");
  assert.equal(read.trouble[1].status, null);
  assert.ok((read.trouble[1].text ?? "").startsWith("Cannot read properties of undefined") && (read.trouble[1].text ?? "").length <= 200);
  assert.deepEqual(read.trouble[2], { at: T - 30_000, what: "request", path: null, status: null, text: null });
  for (const screen of ["1440x900", "big", "1×1", "<script>×900", 1440]) assert.equal(readClientContext({ screen }, NOW).screen, null, String(screen));
});

test("only the newest few troubles are kept, in the order they happened", () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ at: T - (60 - i) * 1_000, what: "request", path: `/api/v1/n${i}`, status: 500 }));
  const read = readClientContext({ trouble: many }, NOW);
  assert.equal(read.trouble.length, TROUBLE_MAX);
  assert.equal(read.trouble[TROUBLE_MAX - 1].path, "/api/v1/n59");
  assert.ok(read.trouble.every((t, i, all) => i === 0 || all[i - 1].at <= t.at));
});

const FULL: TicketContext = {
  page: "/app/find",
  screen: "390×844",
  trouble: [
    { at: T - 3 * MIN, what: "request", path: "/api/v1/deals/find", status: 502, text: null },
    { at: T - 30_000, what: "crash", path: "/app/find", status: null, text: "Server error (reference 123)" },
  ],
  device: "phone",
  browser: "Safari",
  plan: "plan",
  credits: 2,
  runs: [{ at: new Date(T - 65 * MIN).toISOString(), kind: "analyze", status: "free" }],
};

test("a kept context reads back, and a damaged one is an empty one, never an error", () => {
  assert.deepEqual(parseContext(JSON.stringify(FULL)), FULL);
  const empty = parseContext(null);
  assert.deepEqual(empty, { page: null, screen: null, trouble: [], device: null, browser: null, plan: null, credits: null, runs: [] });
  for (const bad of ["", "not json", "null", "[]", "5", '{"trouble":"x","runs":[1,null],"plan":7}']) assert.deepEqual(parseContext(bad), empty, bad);
  assert.deepEqual(ticketContext({ page: "/app", screen: null, trouble: [] }, { device: "computer", browser: "Chrome", plan: "free", credits: null, runs: [] }), { page: "/app", screen: null, trouble: [], device: "computer", browser: "Chrome", plan: "free", credits: null, runs: [] });
});

test("the signs the urgency rules look at", () => {
  assert.deepEqual(urgencySigns(FULL, NOW), { broke: true, runFailed: true, paying: true });
  const calm: TicketContext = { ...FULL, trouble: [{ at: T, what: "request", path: "/api/v1/x", status: 402, text: null }, { at: T, what: "error", path: "/app", status: null, text: "x" }], runs: [], plan: "free", credits: null };
  assert.deepEqual(urgencySigns(calm, NOW), { broke: false, runFailed: false, paying: false });
  // Analyses bought count as paying; a run from yesterday is not "just now".
  assert.equal(urgencySigns({ ...calm, credits: 1 }, NOW).paying, true);
  assert.equal(urgencySigns({ ...calm, runs: [{ at: new Date(T - 20 * 3_600_000).toISOString(), kind: "analyze", status: "failed" }] }, NOW).runFailed, false);
  assert.equal(urgencySigns({ ...calm, trouble: [{ at: T, what: "request", path: "/api/v1/x", status: 500, text: null }] }, NOW).broke, true);
});

test("the context in words, for the admin page and for the AI reading", () => {
  assert.equal(troubleWords(FULL.trouble[0]), "Request /api/v1/deals/find answered 502");
  assert.equal(troubleWords({ at: T, what: "request", path: "/api/v1/x", status: 0, text: null }), "Request /api/v1/x got no answer");
  assert.equal(troubleWords(FULL.trouble[1]), "Page fell over on /app/find: Server error (reference 123)");
  assert.equal(troubleWords({ at: T, what: "error", path: null, status: null, text: null }), "Script error");
  assert.equal(runWords(FULL.runs[0]), "Full analysis got no answer from the AI");
  assert.equal(runWords({ at: "", kind: "quick", status: "started" }), "Quick numbers never finished");
  assert.equal(planWords("plan"), "Monthly plan");
  assert.equal(planWords(null), "Not known");
  assert.equal(before(T - 20_000, NOW), "just before");
  assert.equal(before(T - 3 * MIN, NOW), "3 min before");
  assert.equal(before(T - 65 * MIN, NOW), "1 h 5 min before");
  assert.equal(before(T - 120 * MIN, NOW), "2 h before");
  assert.deepEqual(contextLines(FULL, NOW), [
    "Plan: Monthly plan, 2 single analyses left",
    "Page before writing: /app/find",
    "On: phone, Safari, 390×844",
    "Request /api/v1/deals/find answered 502 (3 min before)",
    "Page fell over on /app/find: Server error (reference 123) (just before)",
    "Full analysis got no answer from the AI (1 h 5 min before)",
  ]);
  assert.deepEqual(contextLines(parseContext(null), NOW), ["Plan: Not known"]);
});

test("an error's words are made safe to keep: an address loses what follows its question mark, a long quote is cut short", () => {
  assert.equal(scrubError("Failed to fetch https://www.renoflip.app/api/v1/analyze?link=https://listing.invalid/home/1#x"), "Failed to fetch https://www.renoflip.app/api/v1/analyze");
  assert.equal(scrubError("Minified React error #418; visit https://react.dev/errors/418?args[]=text&args[]= for the full message"), "Minified React error #418; visit https://react.dev/errors/418 for the full message");
  assert.equal(scrubError("could not load /app/analyze?link=secret now"), "could not load /app/analyze now");
  assert.equal(scrubError(`Unexpected token '<', "<!DOCTYPE html><html><head><title>Something long" is not valid JSON`), `Unexpected token '<', "<!DOCTYPE html><html><he…" is not valid JSON`);
  assert.equal(scrubError("Cannot read properties of undefined (reading 'map')"), "Cannot read properties of undefined (reading 'map')");
  assert.equal(scrubError("a\nb\u0000c"), "a b c");
  assert.equal(scrubError("x".repeat(900)).length, 200);
  // The server reads a browser's error text the same way, whatever the browser did.
  const read = readClientContext({ trouble: [{ at: T, what: "error", path: "/app", text: "boom at https://x.example/p?token=abc" }] }, NOW);
  assert.equal(read.trouble[0].text, "boom at https://x.example/p");
});
