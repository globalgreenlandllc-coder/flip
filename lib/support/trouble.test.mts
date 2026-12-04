/** Contact us: what the app notes going wrong in a tab, and what it never keeps. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TROUBLE_KEEP_MS, TROUBLE_MAX, type Trouble } from "./context.ts";
import { addTrouble, isContactPage, parseTrouble, troubleFromError, troubleFromNoAnswer, troubleFromRequest } from "./trouble.ts";

const T = Date.parse("2026-12-03T20:00:00Z");
const ORIGIN = "https://www.renoflip.app";
const req = (path: string, status: number, at = T): Trouble => ({ at, what: "request", path, status, text: null });

test("a failed call to RenoFlip's own API is a trouble: its path and the answer's number, nothing else", () => {
  assert.deepEqual(troubleFromRequest({ name: `${ORIGIN}/api/v1/analyze?link=https://listing.invalid/1`, responseStatus: 500 }, ORIGIN, T), req("/api/v1/analyze", 500));
  assert.deepEqual(troubleFromRequest({ name: "/api/v1/deals/find", responseStatus: 429 }, ORIGIN, T), req("/api/v1/deals/find", 429));
  // Answers that are fine, pages, other sites, and a browser that does not tell the number.
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/api/v1/analyze`, responseStatus: 200 }, ORIGIN, T), null);
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/app/find`, responseStatus: 500 }, ORIGIN, T), null);
  assert.equal(troubleFromRequest({ name: "https://other.example/api/v1/x", responseStatus: 500 }, ORIGIN, T), null);
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/api/v1/analyze` }, ORIGIN, T), null);
  assert.equal(troubleFromRequest({ name: "http://[bad", responseStatus: 500 }, ORIGIN, T), null);
});

test("being signed out, a picture that is not there, and Contact us's own calls are not troubles", () => {
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/api/v1/numbers`, responseStatus: 401 }, ORIGIN, T), null);
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/api/v1/pictures/abc/1.jpg`, responseStatus: 404 }, ORIGIN, T), null);
  assert.deepEqual(troubleFromRequest({ name: `${ORIGIN}/api/v1/pictures`, responseStatus: 500 }, ORIGIN, T), req("/api/v1/pictures", 500));
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/api/v1/support`, responseStatus: 500 }, ORIGIN, T), null);
  assert.equal(troubleFromRequest({ name: `${ORIGIN}/api/v1/support/seen`, responseStatus: 500 }, ORIGIN, T), null);
});

test("a call to RenoFlip's own API that got no answer is a trouble; one the page gave up is not", () => {
  assert.deepEqual(troubleFromNoAnswer("/api/v1/analyze?link=x", ORIGIN, new TypeError("Failed to fetch"), T), { at: T, what: "request", path: "/api/v1/analyze", status: 0, text: null });
  assert.deepEqual(troubleFromNoAnswer(`${ORIGIN}/api/v1/deals/find`, ORIGIN, "offline", T)?.path, "/api/v1/deals/find");
  const gaveUp = Object.assign(new Error("The user aborted a request."), { name: "AbortError" });
  assert.equal(troubleFromNoAnswer("/api/v1/analyze", ORIGIN, gaveUp, T), null);
  assert.equal(troubleFromNoAnswer("/app/find", ORIGIN, new TypeError("x"), T), null);
  assert.equal(troubleFromNoAnswer("https://other.example/api/v1/x", ORIGIN, new TypeError("x"), T), null);
  assert.equal(troubleFromNoAnswer("/api/v1/support", ORIGIN, new TypeError("x"), T), null);
  assert.equal(troubleFromNoAnswer("http://[bad", ORIGIN, new TypeError("x"), T), null);
});

test("a script error is its first line; noise is not kept; a crash always is", () => {
  assert.deepEqual(troubleFromError("error", "Cannot read x\n    at f (app.js:1)", "/app/find?zip=98000", T), { at: T, what: "error", path: "/app/find", status: null, text: "Cannot read x" });
  for (const noise of ["", "Script error.", "script error", "ResizeObserver loop limit exceeded", "The user aborted a request.", "AbortError: signal is aborted", "NEXT_REDIRECT", 5, null]) assert.equal(troubleFromError("error", noise, "/app", T), null, String(noise));
  assert.deepEqual(troubleFromError("crash", "", "/app/deals", T), { at: T, what: "crash", path: "/app/deals", status: null, text: null });
  assert.equal(troubleFromError("crash", "x".repeat(500), "/app", T)?.text?.length, 200);
});

test("the kept list: the newest few, nothing old, and the same thing at once only one time", () => {
  let list: Trouble[] = [];
  list = addTrouble(list, req("/api/v1/a", 500, T), T);
  list = addTrouble(list, req("/api/v1/a", 500, T + 1_000), T + 1_000);
  assert.equal(list.length, 1);
  list = addTrouble(list, req("/api/v1/a", 500, T + 10_000), T + 10_000);
  list = addTrouble(list, req("/api/v1/a", 502, T + 10_500), T + 10_500);
  assert.equal(list.length, 3);
  for (let i = 0; i < 30; i++) list = addTrouble(list, req(`/api/v1/n${i}`, 500, T + 20_000 + i), T + 20_000 + i);
  assert.equal(list.length, TROUBLE_MAX);
  assert.equal(list[TROUBLE_MAX - 1].path, "/api/v1/n29");
  const later = T + TROUBLE_KEEP_MS + 60_000;
  assert.deepEqual(addTrouble(list, req("/api/v1/new", 500, later), later).map((t) => t.path), ["/api/v1/new"]);
});

test("what the tab kept reads back; anything else is nothing", () => {
  const kept = [req("/api/v1/a", 500, T - 1_000), { at: T - TROUBLE_KEEP_MS - 1, what: "request", path: "/old", status: 500, text: null }, { at: T, what: "odd" }, null, 5];
  assert.deepEqual(parseTrouble(JSON.stringify(kept), T), [req("/api/v1/a", 500, T - 1_000)]);
  for (const bad of [null, "", "x", "{}", "5", "null"]) assert.deepEqual(parseTrouble(bad, T), []);
});

test("Contact us is not the page the person was on", () => {
  assert.equal(isContactPage("/app/contact"), true);
  assert.equal(isContactPage("/app/contact/x"), true);
  assert.equal(isContactPage("/app/contacts"), false);
  assert.equal(isContactPage("/app"), false);
});
