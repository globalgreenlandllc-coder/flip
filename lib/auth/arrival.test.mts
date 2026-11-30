import { test } from "node:test";
import assert from "node:assert/strict";
import { arrival, arrivalWords } from "./arrival.ts";
import { returnTo } from "./return-to.ts";

const HOST = "www.renoflip.app";
const LISTING = "https://www.zillow.com/homedetails/1-Main-St/1_zpid/";

test("a listing handed over by the landing page's box or the browser button is a listing", () => {
  assert.equal(arrival(`/app/analyze?link=${encodeURIComponent(LISTING)}`), "listing");
  assert.equal(arrival(`/app/analyze?listing=${encodeURIComponent(LISTING)}&photos=x`), "listing");
  assert.equal(arrival(`/app/analyze/?link=${encodeURIComponent(LISTING)}`), "listing");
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
});

test("the sentence says what the page it leads to does, and nothing about a finder a deployment does not have", () => {
  assert.equal(arrivalWords("listing", "sign-in", true), "Sign in and your listing opens ready to analyze. Nothing runs until you press Analyze there.");
  assert.equal(arrivalWords("listing", "sign-up", false), "Create your account and your listing opens ready to analyze. Nothing runs until you press Analyze there.");
  assert.match(arrivalWords("zips", "sign-in", true) ?? "", /^Sign in and Find deals opens with your ZIP codes filled in\. Nothing is searched until/);
  assert.match(arrivalWords("find", "sign-up", true) ?? "", /^Create your account and Find deals opens/);
  assert.match(arrivalWords("analyze", "sign-in", false) ?? "", /^Sign in and the analysis page opens/);
  assert.equal(arrivalWords("zips", "sign-in", false), null);
  assert.equal(arrivalWords("find", "sign-up", false), null);
  assert.equal(arrivalWords(null, "sign-in", true), null);
});
