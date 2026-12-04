/** Contact us: the page that may answer a message while it is written. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { HINTS_MAX, hintsFor } from "./hints.ts";

const hrefs = (message: string) => hintsFor(message, null).map((h) => h.href);

test("a few plain words point to the page that answers them", () => {
  assert.deepEqual(hrefs("How do I cancel my plan?"), ["/app/billing"]);
  assert.deepEqual(hrefs("I want a refund please"), ["/refunds"]);
  assert.deepEqual(hrefs("where is my invoice"), ["/app/billing"]);
  assert.deepEqual(hrefs("the browser button does not show"), ["/app/extension"]);
  assert.deepEqual(hrefs("How is the ARV calculated?"), ["/methodology"]);
  assert.deepEqual(hrefs("I ran out of analyses, what is the limit"), ["/app/plans"]);
  assert.deepEqual(hrefs("change my hard money interest"), ["/app/numbers"]);
});

test("nothing for a word or two, nothing for a message about something else, and never a crowd of links", () => {
  assert.deepEqual(hrefs("hi"), []);
  assert.deepEqual(hrefs("     "), []);
  assert.deepEqual(hrefs("The map on Find deals is empty for my town."), []);
  const many = hintsFor("cancel, refund, invoice, pricing, limit, extension, loan, ARV", "billing");
  assert.equal(many.length, HINTS_MAX);
  // A page is offered once, even when two of its words are there.
  assert.deepEqual(hrefs("cancel my plan and send the invoice"), ["/app/billing"]);
  for (const h of many) assert.ok(h.label && h.why && h.href.startsWith("/"));
});

test("a word inside another word is not a match", () => {
  assert.deepEqual(hrefs("the scorecard looks wrong today"), []);
  assert.deepEqual(hrefs("unlimited thanks for this tool"), []);
});
