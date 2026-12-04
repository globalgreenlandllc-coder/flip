import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTACT_EMAIL, CREDIT_REFUND_DAYS, LEGAL, LEGAL_TITLES, LEGAL_UPDATED, LEGAL_UPDATED_ON, legalContact, legalName } from "./legal.ts";
import { disputedWords } from "./billing/checkout.ts";

test("the three policy pages and their names", () => {
  assert.deepEqual(LEGAL, { terms: "/terms", privacy: "/privacy", refunds: "/refunds" });
  assert.deepEqual(LEGAL_TITLES, { terms: "Terms of Service", privacy: "Privacy Policy", refunds: "Refund Policy" });
  assert.equal(LEGAL_UPDATED, "November 30, 2026");
  // All three changed on 2026-12-01: the owner's pricing; the Privacy Policy also says where an account first came from
  // is kept; and again on 2026-12-03 for the Meta Pixel.
  assert.deepEqual(LEGAL_UPDATED_ON, { terms: "December 1, 2026", privacy: "December 4, 2026", refunds: "December 1, 2026" });
  // The owner's "Standard" refunds (2026-11-30).
  assert.equal(CREDIT_REFUND_DAYS, 14);
});

test("the contact address is RenoFlip's own, info@renoflip.app, unless FLIP_CONTACT_EMAIL gives another plain address", () => {
  assert.equal(CONTACT_EMAIL, "info@renoflip.app");
  // Not set: RenoFlip's own public business address (the owner, 2026-11-30).
  assert.equal(legalContact({}), "info@renoflip.app");
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: "" }), "info@renoflip.app");
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: "   " }), "info@renoflip.app");
  // Set to a plain address: it takes the place of the built-in one.
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: " help@stand.test " }), "help@stand.test");
  assert.equal(legalContact({ FLIP_CONTACT_EMAIL: "first.last+tag@sub.example.co" }), "first.last+tag@sub.example.co");
  // Not an address: the built-in one stays, rather than something broken or something that could inject markup.
  for (const bad of ["help", "help@", "@example.com", "help@localhost", "a b@example.com", "<x>@example.com", "help@example.com\nBcc: x@y.z", "help@exa mple.com", `${"a".repeat(250)}@example.com`]) {
    assert.equal(legalContact({ FLIP_CONTACT_EMAIL: bad }), "info@renoflip.app", bad);
  }
});

test("a refused purchase after a dispute says where to write, through the same address", () => {
  assert.equal(disputedWords("info@renoflip.app"), "A payment on your account was disputed, so buying is paused until we have reviewed it. Please write to info@renoflip.app to sort it out.");
  assert.match(disputedWords("help@stand.test"), /Please write to help@stand\.test to sort it out\.$/);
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
