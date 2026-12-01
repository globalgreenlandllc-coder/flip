import { test } from "node:test";
import assert from "node:assert/strict";
import { SOURCE_SITES, linkIsThisStreet, listingLinks, looksBlocked, onSite, robotsAllows, robotsNormal, robotsRules, sourceHome, type SourceHome } from "./sources.ts";

const HOME = sourceHome({ address: "608 Sample St NE, Fixture Falls, WA 98000", mls: "2571668", price: 549_000 }) as SourceHome;

test("sources: the form's address is read once, and anything else is said, never asked", () => {
  assert.equal(HOME.streetLine, "608 Sample St NE");
  assert.equal(HOME.city, "Fixture Falls");
  assert.equal(HOME.st, "WA");
  assert.equal(HOME.zip, "98000");
  assert.equal(HOME.mls, "2571668");
  assert.equal(HOME.price, 549_000);
  for (const bad of ["", "608 Sample St", "608 Sample St, Fixture Falls, WA", "Sample St, Fixture Falls, WA 98000", "608 Sample St, Fixture Falls, WA 98000<script>", "x".repeat(161), "608 Sample St, Fixture Falls, WA 98000?q=1"]) {
    assert.ok("error" in sourceHome({ address: bad }), bad);
  }
  assert.ok("error" in sourceHome({ address: "608 Sample St, Fixture Falls, WA 98000", mls: "25/71" }), "an MLS number with a slash");
  assert.equal((sourceHome({ address: "608 Sample St, Fixture Falls, WA 98000", price: -3 }) as SourceHome).price, null);
  assert.equal((sourceHome({ address: "608 Sample St, Fixture Falls, WA 98000", mls: "" }) as SourceHome).mls, null);
  assert.equal((sourceHome({ address: "  608   Sample St,  Fixture Falls,  wa 98000-1234 " }) as SourceHome).st, "WA");
});

test("sources: each site asks only its own host, and its links are made from the address alone", () => {
  for (const site of SOURCE_SITES) {
    const f = site.find;
    const urls = f.kind === "direct" ? f.urls(HOME) : f.kind === "list" ? [f.list(HOME)] : f.kind === "mls" ? [f.url(HOME, HOME.mls!)] : [];
    for (const url of urls) assert.equal(new URL(url).hostname, site.host, `${site.id}: ${url}`);
  }
  const by = (id: string) => SOURCE_SITES.find((s) => s.id === id)!.find;
  const c21 = by("century21");
  assert.equal(c21.kind === "list" && c21.list(HOME), "https://www.century21.com/homes/list/zip/wa/98000");
  const movoto = by("movoto");
  assert.equal(movoto.kind === "list" && movoto.list(HOME), "https://www.movoto.com/fixture-falls-wa/98000/");
  const pnw = by("pnwresidences");
  assert.equal(pnw.kind === "mls" && pnw.url(HOME, "2571668"), "https://www.pnwresidences.com/property-search/detail/69/2571668/608-sample-st-ne-fixture-falls-wa-98000/");
  const every = by("everydoor");
  assert.equal(every.kind === "mls" && every.url(HOME, "2571668"), "https://everydoorrealestate.com/listing/nwmls/2571668/Fixture-Falls/608-Sample-St-NE/");
  const estately = by("estately");
  assert.ok(estately.kind === "direct" && estately.urls(HOME).length <= 2);
  assert.equal(by("homes").kind, "none");
  // A ZIP+4 typed in the form: Estately's links end in the five digits.
  const plus4 = sourceHome({ address: "608 Sample St NE, Fixture Falls, WA 98000-1234" }) as SourceHome;
  assert.equal(plus4.zip, "98000");
  const urls = estately.kind === "direct" ? estately.urls(plus4) : [];
  assert.ok(urls.length > 0, "Estately has links for a ZIP+4 address");
  assert.ok(urls.every((u) => u.endsWith("-fixture-falls-wa-98000")), urls.join(" "));
  assert.equal(by("windermere").kind, "none");
});

test("sources: a list page's listing links, on its own host only, each once, with the street they name", () => {
  const html = `
    <a href="/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC">608 Sample St NE</a>
    <a href="https://www.century21.com/homes/detail/wa/fixture-falls/610-sample-st-ne/lid-P00800000DEF">610</a>
    <a href="/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC?x=1">again</a>
    <a href="https://evil.example/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000XYZ">elsewhere</a>
    <a href="http://www.century21.com/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000HTTP">plain http</a>
    <a href="https://www.century21.com:8443/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000PORT">a port</a>
    <script>{"url":"\\/homes\\/detail\\/wa\\/fixture-falls\\/12-other-rd\\/lid-P0080000GHI"}</script>`;
  const detail = (SOURCE_SITES.find((s) => s.id === "century21")!.find as { detail: RegExp }).detail;
  const links = listingLinks(html, "https://www.century21.com/homes/list/zip/wa/98000", "www.century21.com", detail);
  assert.deepEqual(
    links.map((l) => [l.url, l.street]),
    [
      ["https://www.century21.com/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC", "608-sample-st-ne"],
      ["https://www.century21.com/homes/detail/wa/fixture-falls/610-sample-st-ne/lid-P00800000DEF", "610-sample-st-ne"],
      ["https://www.century21.com/homes/detail/wa/fixture-falls/12-other-rd/lid-P0080000GHI", "12-other-rd"],
    ],
  );
  assert.equal(linkIsThisStreet("608-sample-st-ne", HOME), true);
  assert.equal(linkIsThisStreet("608-ne-sample-st", HOME), true, "the direction before the street");
  assert.equal(linkIsThisStreet("610-sample-st-ne", HOME), false);
  assert.equal(linkIsThisStreet("608-other-st-ne", HOME), false);
  assert.equal(linkIsThisStreet("608-sample-st-ne-fixture-falls-wa-98000", HOME), true, "Movoto's links carry the city too");
});

test("sources: an address on the site is https, its own host, no port, no user name", () => {
  assert.equal(onSite("https://www.century21.com/x", "www.century21.com")?.toString(), "https://www.century21.com/x");
  assert.equal(onSite("/x", "www.century21.com", "https://www.century21.com/list")?.toString(), "https://www.century21.com/x");
  for (const bad of ["http://www.century21.com/x", "https://www.century21.com:8443/x", "https://user:pw@www.century21.com/x", "https://century21.com/x", "https://www.century21.com.evil.example/x", "ftp://www.century21.com/x", "not a url"]) {
    assert.equal(onSite(bad, "www.century21.com"), null, bad);
  }
});

test("sources: robots.txt paths and rules written one way before matching (RFC 9309 2.2.2)", () => {
  assert.equal(robotsNormal("/%7Euser/"), "/~user/");
  assert.equal(robotsNormal("/%68omes/x"), "/homes/x");
  assert.equal(robotsNormal("/a%2fb%3f"), "/a%2Fb%3F", "reserved characters stay encoded, in capitals");
  assert.equal(robotsNormal("/café"), "/caf%C3%A9");
  const rules = robotsRules("User-agent: *\nDisallow: /~user/\nDisallow: /homes/\nDisallow: /café\nDisallow: /a%2fb");
  assert.equal(robotsAllows(rules, "/%7Euser/page"), false);
  assert.equal(robotsAllows(rules, "/%68omes/x"), false);
  assert.equal(robotsAllows(rules, "/caf%C3%A9/menu"), false);
  assert.equal(robotsAllows(rules, "/caf%c3%a9"), false, "lower-case escapes too");
  assert.equal(robotsAllows(rules, "/a%2Fb/c"), false);
  assert.equal(robotsAllows(rules, "/a/b/c"), true, "an encoded slash is not a slash");
});

test("sources: robots.txt lines end in CRLF, LF or a lone CR", () => {
  for (const nl of ["\r\n", "\n", "\r"]) {
    const rules = robotsRules(["User-agent: *", "Disallow: /private/", "Allow: /private/ok"].join(nl));
    assert.equal(robotsAllows(rules, "/private/x"), false, JSON.stringify(nl));
    assert.equal(robotsAllows(rules, "/private/ok"), true, JSON.stringify(nl));
  }
});

test("sources: robots.txt for every reader, the longest rule deciding (RFC 9309)", () => {
  const rules = robotsRules(`
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /autocomplete/
Disallow: /search
Allow: /search/ok$
Disallow: */mls_
Disallow:

User-agent: Baiduspider
User-agent: *
Disallow: /homes/
Allow: /homes/list/
# a comment
`);
  assert.equal(robotsAllows(rules, "/autocomplete/x"), false);
  assert.equal(robotsAllows(rules, "/search?q=1"), false);
  assert.equal(robotsAllows(rules, "/search/ok"), true);
  assert.equal(robotsAllows(rules, "/search/ok/more"), false);
  assert.equal(robotsAllows(rules, "/wa/fixture-falls/mls_123"), false);
  assert.equal(robotsAllows(rules, "/homes/detail/x"), false);
  assert.equal(robotsAllows(rules, "/homes/list/zip/wa/98000"), true);
  assert.equal(robotsAllows(rules, "/wa/fixture-falls/608-sample-st/pid_1/"), true, "a path no rule names");
  assert.deepEqual(robotsRules("User-agent: Googlebot\nDisallow: /"), [], "rules for another reader only");
  assert.equal(robotsAllows([], "/anything"), true);
});

test("sources: a block page or status is told from a listing", () => {
  assert.equal(looksBlocked(403, "<html>listing</html>"), true);
  assert.equal(looksBlocked(429, ""), true);
  assert.equal(looksBlocked(200, "<title>Just a moment...</title>"), true);
  assert.equal(looksBlocked(200, '<div id="px-captcha"></div>'), true);
  assert.equal(looksBlocked(200, "<h1>Access Denied</h1>"), true);
  assert.equal(looksBlocked(200, "<h1>608 Sample St NE</h1><img src=x>"), false);
  assert.equal(looksBlocked(404, "not here"), false);
});
