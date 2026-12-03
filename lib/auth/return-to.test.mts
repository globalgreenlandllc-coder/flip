import { test } from "node:test";
import assert from "node:assert/strict";
import { afterSignIn, returnTo, withReturn } from "./return-to.ts";

const LINK = "/app/analyze?link=https%3A%2F%2Fwww.zillow.com%2Fhomedetails%2F1-Main-St%2F1_zpid%2F";

test("a path on this site is handed on as it is", () => {
  assert.equal(returnTo(LINK, "www.renoflip.app"), LINK);
  assert.equal(returnTo("/app", "www.renoflip.app"), "/app");
  assert.equal(returnTo("/app/deals#top", null), "/app/deals#top");
});

test("a full address on this same host is turned into its path", () => {
  assert.equal(returnTo(`https://www.renoflip.app${LINK}`, "www.renoflip.app"), LINK);
  assert.equal(returnTo(`http://localhost:3417${LINK}`, "localhost:3417"), LINK);
  assert.equal(returnTo("https://WWW.RenoFlip.app/app", "www.renoflip.app"), "/app");
});

test("another site, or something that is not an address, is dropped", () => {
  for (const bad of [
    "https://evil.example/app",
    "https://www.renoflip.app.evil.example/app",
    "//evil.example/app",
    "/\\evil.example/app",
    "javascript:alert(1)",
    "data:text/html,hi",
    "app/analyze",
    "",
    7,
    null,
    undefined,
    `/${"a".repeat(2_001)}`,
  ]) {
    assert.equal(returnTo(bad, "www.renoflip.app"), null, String(bad).slice(0, 40));
  }
  // A full address with no host to compare with is not trusted.
  assert.equal(returnTo("https://www.renoflip.app/app", null), null);
});

test("a path that resolves to two slashes is another site, and is dropped", () => {
  // Each of these became "//evil.example" once the address was normalised (the review of 2026-11-29).
  for (const bad of ["/.//evil.example", "/app/..//evil.example", "/app/..//evil.example/app?x=1", "/./\\evil.example", "https://www.renoflip.app//evil.example", "https://www.renoflip.app/app/..//evil.example"]) {
    assert.equal(returnTo(bad, "www.renoflip.app"), null, bad);
  }
  // Dots that stay on this site are resolved and handed on; two slashes further down a path are only a path.
  assert.equal(returnTo("/app/../app/deals", "www.renoflip.app"), "/app/deals");
  assert.equal(returnTo("/app/analyze?link=https://x.example//y", "www.renoflip.app"), "/app/analyze?link=https://x.example//y");
  assert.equal(returnTo("/app//deals", "www.renoflip.app"), "/app//deals");
});

test("the other sign page carries the place to return to", () => {
  assert.equal(withReturn("/sign-up", LINK), `/sign-up?redirect_url=${encodeURIComponent(LINK)}`);
  assert.equal(withReturn("/sign-in", null), "/sign-in");
});

// RenoFlip's own sign-in forms (2026-12-03) send the person here themselves, so this rule is what stands between a
// signed-in person and a circle of sign pages.
test("someone signed in goes where they were going, or to the workspace; never to a sign page", () => {
  assert.equal(afterSignIn(null), "/app");
  assert.equal(afterSignIn("/app/find?zip=98000"), "/app/find?zip=98000");
  for (const round of ["/sign-in", "/sign-up", "/sign-in/", "/sign-in/basic", "/sign-up/sso-callback", "/sign-in?redirect_url=%2Fapp", "/sign-up#top"]) assert.equal(afterSignIn(round), "/app");
  // A page that only starts like one is not one.
  assert.equal(afterSignIn("/sign-insights"), "/sign-insights");
});
