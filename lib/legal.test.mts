import { test } from "node:test";
import assert from "node:assert/strict";
import { LEGAL, LEGAL_TITLES, LEGAL_UPDATED, legalContact, legalName } from "./legal.ts";

test("the three policy pages and their names", () => {
  assert.deepEqual(LEGAL, { terms: "/terms", privacy: "/privacy", refunds: "/refunds" });
  assert.deepEqual(LEGAL_TITLES, { terms: "Terms of Service", privacy: "Privacy Policy", refunds: "Refund Policy" });
  assert.equal(LEGAL_UPDATED, "November 30, 2026");
});

test("the contact address comes only from FLIP_CONTACT_EMAIL, and only when it is an address", () => {
  // Not set yet (the owner's answer of 2026-11-30): no address, none guessed.
  assert.equal(legalContact({}), null);
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: "" }), null);
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: "   " }), null);
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: " help@stand.test " }), "help@stand.test");
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: "first.last+tag@sub.example.co" }), "first.last+tag@sub.example.co");
  // Not an address: nothing is shown rather than something broken or something that could inject markup.
  for (const bad of ["help", "help@", "@example.com", "help@localhost", "a b@example.com", "<x>@example.com", "help@example.com\nBcc: x@y.z", "help@exa mple.com", `${"a".repeat(250)}@example.com`]) {
    assert.equal(legalContact({ FLIP_CONTACT_EMAIL: bad }), null, bad);
  }
});

test("the business name comes only from FLIP_LEGAL_NAME, plain words only", () => {
  // The owner's answer of 2026-11-30: "Just 'RenoFlip' for now".
  assert.equal(legalName({}), null);
  assert.equal(legalName({ FLIP_LEGAL_NAME: "  " }), null);
  assert.equal(legalName({ FLIP_LEGAL_NAME: " Example Homes, LLC " }), "Example Homes, LLC");
  assert.equal(legalName({ FLIP_LEGAL_NAME: "O’Neil & Sons (Seattle) Inc." }), "O’Neil & Sons (Seattle) Inc.");
  assert.equal(legalName({ FLIP_LEGAL_NAME: "Two   spaces" }), "Two spaces");
  for (const bad of ["<script>", "Name\nother", "...", "a".repeat(121), "http://x.y/z"]) {
    assert.equal(legalName({ FLIP_LEGAL_NAME: bad }), null, bad);
  }
});
