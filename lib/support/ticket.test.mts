/** Contact us: what a message may be, how many a person may send, how urgent one is, and the answer's email link. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANSWER_MAX, KINDS, KIND_INFO, LIMITS, MESSAGE_MAX, MESSAGE_MIN, SAME_WITHIN_MS, STATUSES, STATUS_FOR_PERSON, answerMailto, byNeed, firstWords, limitProblem, moreUrgent, needsYou, readMessage, sameAsLast, ticketNumber, tidyText, urgencyByRules, wellFormed } from "./ticket.ts";

const NOW = new Date("2026-12-03T20:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;

test("a message needs a kind this form knows and something said", () => {
  assert.deepEqual(readMessage({ kind: "problem", message: "  The analysis stops at the photos.  " }), { ok: true, kind: "problem", message: "The analysis stops at the photos." });
  for (const bad of [undefined, null, "x", 3, [], { kind: "spam", message: "long enough to say something" }, { message: "long enough to say something" }]) {
    const read = readMessage(bad);
    assert.equal(read.ok, false);
    if (!read.ok) assert.equal(read.field, "kind");
  }
  for (const bad of [{ kind: "idea" }, { kind: "idea", message: 5 }, { kind: "idea", message: "   " }, { kind: "idea", message: "too short" }]) {
    const read = readMessage(bad);
    assert.equal(read.ok, false);
    if (!read.ok) assert.equal(read.field, "message");
  }
  assert.equal(readMessage({ kind: "idea", message: "x".repeat(MESSAGE_MIN) }).ok, true);
  assert.equal(readMessage({ kind: "idea", message: "x".repeat(MESSAGE_MAX) }).ok, true);
  const long = readMessage({ kind: "idea", message: "x".repeat(MESSAGE_MAX + 1) });
  assert.equal(long.ok, false);
  if (!long.ok) assert.match(long.error, /4,001 characters; the most is 4,000/);
});

test("a message is tidied: one kind of line end, no control characters, no wall of empty lines", () => {
  assert.equal(tidyText("a\r\nb\rc"), "a\nb\nc");
  assert.equal(tidyText("a\u0000b\u0007c\u007f"), "abc");
  assert.equal(tidyText("a\n\n\n\n\n\nb"), "a\n\n\nb");
  assert.equal(tidyText("\n  kept\ttab  \n"), "kept\ttab");
  const read = readMessage({ kind: "question", message: "Line one\u0000\r\n\r\nLine two is here" });
  assert.equal(read.ok && read.message, "Line one\n\nLine two is here");
});

test("every kind and every state has its words", () => {
  for (const k of KINDS) assert.ok(KIND_INFO[k].label && KIND_INFO[k].hint && KIND_INFO[k].ask);
  for (const s of STATUSES) assert.ok(STATUS_FOR_PERSON[s]);
  assert.ok(ANSWER_MAX > MESSAGE_MAX);
});

test("a person may send a few messages an hour and some more a day, and is told which limit it is", () => {
  assert.equal(limitProblem([], NOW), null);
  const hourFull = Array.from({ length: LIMITS.hour }, (_, i) => ago((i + 1) * MIN));
  assert.equal(limitProblem(hourFull.slice(1), NOW), null);
  assert.match(limitProblem(hourFull, NOW) ?? "", /last hour/);
  // The same number spread over the day is fine; a message older than an hour frees the hour.
  assert.equal(limitProblem(Array.from({ length: LIMITS.hour }, (_, i) => ago(HOUR + (i + 1) * MIN)), NOW), null);
  const dayFull = Array.from({ length: LIMITS.day }, (_, i) => ago(2 * HOUR + i * 30 * MIN));
  assert.match(limitProblem(dayFull, NOW) ?? "", /today/);
  // Yesterday's do not count.
  assert.equal(limitProblem(Array.from({ length: 40 }, () => ago(25 * HOUR)), NOW), null);
});

test("the same words sent twice within ten minutes are one ticket", () => {
  const last = { kind: "problem", message: "It broke again.", createdAt: ago(2 * MIN) };
  assert.equal(sameAsLast(last, "problem", "It broke again.", NOW), true);
  assert.equal(sameAsLast(last, "question", "It broke again.", NOW), false);
  assert.equal(sameAsLast(last, "problem", "It broke again!", NOW), false);
  assert.equal(sameAsLast({ ...last, createdAt: ago(SAME_WITHIN_MS + 1) }, "problem", "It broke again.", NOW), false);
  assert.equal(sameAsLast(null, "problem", "It broke again.", NOW), false);
  assert.equal(sameAsLast(undefined, "problem", "It broke again.", NOW), false);
});

test("urgency before anyone has read it: money first, a problem the app saw or a paying person's, an idea can wait", () => {
  const calm = { broke: false, runFailed: false, paying: false };
  assert.equal(urgencyByRules("billing", calm), "high");
  assert.equal(urgencyByRules("problem", calm), "normal");
  assert.equal(urgencyByRules("problem", { ...calm, broke: true }), "high");
  assert.equal(urgencyByRules("problem", { ...calm, runFailed: true }), "high");
  assert.equal(urgencyByRules("problem", { ...calm, paying: true }), "high");
  assert.equal(urgencyByRules("question", { broke: true, runFailed: true, paying: true }), "normal");
  assert.equal(urgencyByRules("idea", { broke: true, runFailed: true, paying: true }), "low");
});

test("the more urgent of two wins, so a reading can raise a ticket and never lower it", () => {
  assert.equal(moreUrgent("normal", "high"), "high");
  assert.equal(moreUrgent("high", "low"), "high");
  assert.equal(moreUrgent("low", "normal"), "normal");
  assert.equal(moreUrgent("low", "low"), "low");
});

test("the admin list: what waits first, the urgent on top, the longest waiting before the newer, then what is done, newest first", () => {
  const row = (id: number, status: string, urgency: string, minutesAgo: number) => ({ id, status, urgency, createdAt: ago(minutesAgo * MIN) });
  const rows = [row(1, "done", "high", 500), row(2, "new", "normal", 10), row(3, "open", "high", 5), row(4, "new", "high", 90), row(5, "done", "low", 20), row(6, "new", "low", 300), row(7, "new", "odd", 50)];
  assert.deepEqual(byNeed(rows).map((r) => r.id), [4, 3, 7, 2, 6, 5, 1]);
  assert.equal(needsYou("new"), true);
  assert.equal(needsYou("open"), true);
  assert.equal(needsYou("done"), false);
  // The list given is not changed.
  assert.equal(rows[0].id, 1);
});

test("a ticket's number and a message's first words", () => {
  assert.equal(ticketNumber(42), "#42");
  assert.equal(firstWords("Short one."), "Short one.");
  assert.equal(firstWords("Two\n\nlines   here"), "Two lines here");
  const cut = firstWords("The analysis page keeps turning and never shows the result when I add more than ten photos of the house", 60);
  assert.ok(cut.endsWith("…") && cut.length <= 61, cut);
  assert.ok(!cut.includes("  "));
});

test("the answer's email link: to the person, the ticket in the subject, the answer, then what they wrote", () => {
  const link = answerMailto({ to: "dana+flips@example.com", id: 7, answer: " Hi Dana,\nWe are looking into it.\nRenoFlip support ", message: "It broke.\nTwice & again?" });
  assert.ok(link.startsWith("mailto:dana%2Bflips@example.com?subject=RenoFlip%20support%20%237&body="), link);
  const body = decodeURIComponent(link.split("&body=")[1]);
  assert.equal(body, "Hi Dana,\nWe are looking into it.\nRenoFlip support\n\nYou wrote:\n> It broke.\n> Twice & again?\n");
  // Nothing of the message can add a header to the email: every & and line end is encoded.
  assert.equal(link.split("?")[1].split("&").length, 2);
  assert.ok(!/[\n\r ]/.test(link));
});

test("a long message is cut in the email's quote, never the answer, so the link stays one a mail app takes", () => {
  const answer = "Thanks for writing. ".repeat(20).trim();
  const link = answerMailto({ to: "a@b.co", id: 1, answer, message: "word ".repeat(800) });
  assert.ok(link.length <= 1_800, String(link.length));
  const body = decodeURIComponent(link.split("&body=")[1]);
  assert.ok(body.startsWith(answer));
  assert.ok(body.includes("You wrote:") && body.trimEnd().endsWith("…"));
  // An answer longer than the room there is keeps whole, with no quote.
  const big = answerMailto({ to: "a@b.co", id: 1, answer: "y".repeat(2_500), message: "hello there" });
  assert.equal(decodeURIComponent(big.split("&body=")[1]), `${"y".repeat(2_500)}\n\n`);
});

test("emoji never break the email link: a quote is cut between characters, and half a character is made whole", () => {
  // The review of 2026-12-03: a long message of emoji was cut in the middle of one, and the link could not be made,
  // which took the admin page down for that ticket.
  for (const message of ["🙂".repeat(200) + "x", "The page broke 😡 ".repeat(120), "👨‍👩‍👧‍👦".repeat(90), "x".repeat(1_799) + "🙂"]) {
    const link = answerMailto({ to: "a@b.co", id: 3, answer: "Hi,\nWe are on it. 👍\nRenoFlip support", message });
    assert.ok(link.length <= 1_800, String(link.length));
    const body = decodeURIComponent(link.split("&body=")[1]);
    assert.ok(body.startsWith("Hi,\nWe are on it. 👍\nRenoFlip support\n\nYou wrote:\n> "), body.slice(0, 60));
    assert.ok(!body.includes("\uFFFD"), "a character was cut in half");
  }
  // Half a character already in what was written (a pasted fragment) is made a whole "unknown character".
  const half = "broken \uD83D end";
  assert.equal(wellFormed(half), "broken \uFFFD end");
  assert.equal(wellFormed("fine 🙂 text"), "fine 🙂 text");
  assert.doesNotThrow(() => answerMailto({ to: "a@b.co", id: 1, answer: `Hi \uDE00`, message: half }));
  const read = readMessage({ kind: "idea", message: `An idea with half a character \uD83D in it` });
  assert.equal(read.ok && read.message, "An idea with half a character \uFFFD in it");
});
