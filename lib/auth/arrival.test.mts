import { test } from "node:test";
import assert from "node:assert/strict";
import { arrival, arrivalWords } from "./arrival.ts";
import { afterSignIn, returnTo } from "./return-to.ts";

const HOST = "www.renoflip.app";
const LISTING = "https://www.zillow.com/homedetails/1-Main-St/1_zpid/";
const FINDER = "/app/analyze?from=finder&address=1420+Stand+Ave%2C+Seattle%2C+WA+98103&price=549000&beds=3&baths=2&sqft=1840";

test("a listing handed over by the landing page's box or the browser button is a listing", () => {
  assert.equal(arrival(`/app/analyze?link=${encodeURIComponent(LISTING)}`), "listing");
  assert.equal(arrival(`/app/analyze?listing=${encodeURIComponent(LISTING)}&photos=x`), "listing");
  assert.equal(arrival(`/app/analyze/?link=${encodeURIComponent(LISTING)}`), "listing");
});

test("a home handed over by the deal finder is a home only when the page would fill it in", () => {
  assert.equal(arrival(FINDER), "home");
  // The page's own reader wants an address and a price: without either, it opens empty.
  assert.equal(arrival("/app/analyze?from=finder&address=1420+Stand+Ave%2C+Seattle%2C+WA+98103"), "analyze");
  assert.equal(arrival("/app/analyze?from=finder&price=549000"), "analyze");
  assert.equal(arrival("/app/analyze?from=finder"), "analyze");
});

test("the analysis page with nothing a page would fill in is only the analysis page", () => {
  for (const to of ["/app/analyze", "/app/analyze?link=", "/app/analyze?link=not-a-link", "/app/analyze?link=javascript:alert(1)", `/app/analyze?link=${encodeURIComponent("https://x.example/a b")}`, `/app/analyze?link=${encodeURIComponent(`https://x.example/${"a".repeat(2_000)}`)}`]) {
    assert.equal(arrival(to), "analyze", to.slice(0, 60));
  }
});

test("zip codes the finder would take are zip codes; anything else is only the finder", () => {
  assert.equal(arrival("/app/find?zips=98103%2C+98117"), "zips");
  assert.equal(arrival("/app/find?zips=98103"), "zips");
  for (const to of ["/app/find", "/app/find?zips=", "/app/find?zips=seattle", "/app/find?zips=9810", `/app/find?zips=${"98103,".repeat(60)}`]) assert.equal(arrival(to), "find", to.slice(0, 40));
});

test("anywhere else, or nowhere, says nothing", () => {
  for (const to of [null, "", "/app", "/app/deals", "/app/analyzer?link=https://x.example/", "/app/find/more?zips=98103", "/", "app/analyze?link=https://x.example/", "//evil.example/app/analyze?link=https://x.example/"]) {
    assert.equal(arrival(to), null, String(to));
  }
});

test("it reads only what the return rule has let through", () => {
  // Another site's address never becomes a sentence: returnTo drops it before arrival sees it.
  assert.equal(arrival(returnTo(`https://evil.example/app/analyze?link=${encodeURIComponent(LISTING)}`, HOST)), null);
  assert.equal(arrival(returnTo(`//evil.example/app/analyze?link=${encodeURIComponent(LISTING)}`, HOST)), null);
  // Clerk hands the full address of the page the visitor asked for: this site's own becomes its path.
  assert.equal(arrival(returnTo(`https://${HOST}/app/analyze?link=${encodeURIComponent(LISTING)}`, HOST)), "listing");
  assert.equal(arrival(returnTo(`https://${HOST}/app/find?zips=98103%2C98117`, HOST)), "zips");
  assert.equal(arrival(returnTo(`https://${HOST}${FINDER}`, HOST)), "home");
});

test("the sentence says what is certain from the address, and nothing about a finder a deployment does not have", () => {
  assert.equal(arrivalWords("listing", "sign-in", true), "Sign in and your listing opens.");
  assert.equal(arrivalWords("listing", "sign-up", false), "Create your account and your listing opens.");
  assert.equal(arrivalWords("home", "sign-in", true), "Sign in and the home you picked opens, filled in.");
  assert.match(arrivalWords("zips", "sign-in", true) ?? "", /^Sign in and Find deals opens with your ZIP codes filled in\. Nothing is searched until/);
  assert.match(arrivalWords("find", "sign-up", true) ?? "", /^Create your account and Find deals opens/);
  assert.match(arrivalWords("analyze", "sign-in", false) ?? "", /^Sign in and the analysis page opens/);
  assert.equal(arrivalWords("zips", "sign-in", false), null);
  assert.equal(arrivalWords("find", "sign-up", false), null);
  assert.equal(arrivalWords(null, "sign-in", true), null);
});

test("a listing or a home is never promised not to start an analysis", () => {
  // A link pressed in the workspace leaves a note that starts the analysis when the page opens; a person whose
  // session ran out arrives here with it. The page cannot see that note, so it does not say that nothing runs.
  for (const page of ["sign-in", "sign-up"] as const) for (const kind of ["listing", "home"] as const) assert.doesNotMatch(arrivalWords(kind, page, true) ?? "", /nothing|until|press/i, `${kind} ${page}`);
});

test("someone already signed in goes where they were going, or to the workspace, never back to a sign page", () => {
  assert.equal(afterSignIn(null), "/app");
  assert.equal(afterSignIn("/app/deals"), "/app/deals");
  assert.equal(afterSignIn(`/app/analyze?link=${encodeURIComponent(LISTING)}`), `/app/analyze?link=${encodeURIComponent(LISTING)}`);
  for (const circle of ["/sign-in", "/sign-in/", "/sign-up", "/sign-in/factor-one", "/sign-up/verify-email-address", "/sign-in?redirect_url=%2Fsign-in", "/sign-up#x"]) assert.equal(afterSignIn(circle), "/app", circle);
  // A page that only begins like one is not one.
  assert.equal(afterSignIn("/sign-inn"), "/sign-inn");
  // Through the return rule: another site never, a sign page never.
  assert.equal(afterSignIn(returnTo("https://evil.example/app", HOST)), "/app");
  assert.equal(afterSignIn(returnTo(`https://${HOST}/sign-in?redirect_url=%2Fapp`, HOST)), "/app");
});
