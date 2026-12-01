import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_REQUESTS, checkSources, type SourceFetch } from "./sources-check.ts";
import { SOURCE_SITES, sourceHome, type SourceHome, type SourceSite } from "./sources.ts";

const HOME = sourceHome({ address: "608 Sample St NE, Fixture Falls, WA 98000", price: 549_000 }) as SourceHome;
const WITH_MLS = { ...HOME, mls: "2571668" };

/** A listing page as these sites serve one: its address, price and photos. */
function listingPage(address: string, price: number, photos = 3): string {
  const imgs = Array.from({ length: photos }, (_, i) => `https://img.example-cdn.test/p/${i + 1}.jpg`);
  const [street, city, rest] = address.split(", ");
  const [st, zip] = rest.split(" ");
  const ld = { "@context": "https://schema.org", "@type": "SingleFamilyResidence", name: street, address: { "@type": "PostalAddress", streetAddress: street, addressLocality: city, addressRegion: st, postalCode: zip }, offers: { "@type": "Offer", price: String(price), priceCurrency: "USD" }, image: imgs };
  return `<!doctype html><html><head><title>${address} | Listing</title><meta property="og:title" content="${address}">${imgs[0] ? `<meta property="og:image" content="${imgs[0]}">` : ""}<script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><h1>${address}</h1><p>$${price.toLocaleString("en-US")}</p>${imgs.map((p) => `<img src="${p}" alt="">`).join("")}</body></html>`;
}

type Page = { status?: number; body?: string; location?: string } | Error;

/**
 * A fetch that answers from a table of pages, and keeps the order it was asked in. Like the app's safe fetch with
 * redirect "manual" (which the check always asks for): a redirect comes back as it is, its location made whole.
 */
function fakeFetch(pages: Record<string, Page>): SourceFetch & { asked: string[] } {
  const asked: string[] = [];
  const f = (async (url: string, options?: { redirect?: string }) => {
    assert.equal(options?.redirect, "manual", "the check follows redirects itself");
    asked.push(url);
    const p = pages[url];
    if (p instanceof Error) throw p;
    if (!p) return { url, status: 404, ok: false, contentType: "text/html", body: Buffer.from("not found") };
    const status = p.status ?? (p.location ? 302 : 200);
    return { url, status, ok: status >= 200 && status < 300, contentType: "text/html", body: Buffer.from(p.body ?? ""), ...(p.location ? { location: new URL(p.location, url).toString() } : {}) };
  }) as SourceFetch & { asked: string[] };
  f.asked = asked;
  return f;
}

const site = (id: string): SourceSite => SOURCE_SITES.find((s) => s.id === id)!;
const C21_LIST = "https://www.century21.com/homes/list/zip/wa/98000";
const C21_HOME = "https://www.century21.com/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC";

test("sources check: a list page, then this home's listing with photos: works", async () => {
  const fetch = fakeFetch({
    "https://www.century21.com/robots.txt": { body: "User-agent: *\nDisallow: /search\nAllow: /homes/" },
    [C21_LIST]: { body: `<a href="/homes/detail/wa/fixture-falls/610-sample-st-ne/lid-P0X">610</a><a href="/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC">608</a>` },
    [C21_HOME]: { body: listingPage("608 Sample St NE, Fixture Falls, WA 98000", 549_000, 5) },
  });
  const [row] = await checkSources(HOME, { fetch, sites: [site("century21")] });
  assert.equal(row.verdict, "works", row.why);
  assert.equal(row.photos, 5);
  assert.equal(row.requests, 2);
  assert.equal(row.tried, C21_HOME);
  assert.deepEqual(fetch.asked, ["https://www.century21.com/robots.txt", C21_LIST, C21_HOME]);
});

test("sources check: a path robots.txt disallows is never asked", async () => {
  const fetch = fakeFetch({ "https://www.century21.com/robots.txt": { body: "User-agent: *\nDisallow: /homes/list/" } });
  const [row] = await checkSources(HOME, { fetch, sites: [site("century21")] });
  assert.equal(row.verdict, "robots");
  assert.equal(row.requests, 0);
  assert.deepEqual(fetch.asked, ["https://www.century21.com/robots.txt"]);
});

test("sources check: robots.txt that cannot be read stops the site; one that is not there allows it", async () => {
  const down = fakeFetch({ "https://www.century21.com/robots.txt": { status: 503 } });
  assert.equal((await checkSources(HOME, { fetch: down, sites: [site("century21")] }))[0].verdict, "robots");
  assert.deepEqual(down.asked, ["https://www.century21.com/robots.txt"]);
  const none = fakeFetch({ [C21_LIST]: { body: "<p>nothing listed</p>" } });
  const [row] = await checkSources(HOME, { fetch: none, sites: [site("century21")] });
  assert.equal(row.verdict, "not-found");
  assert.match(row.why, /no listing links/);
});

test("sources check: a challenge page or a 403 is blocked; another home's page is not this home", async () => {
  const blocked = fakeFetch({ "https://www.century21.com/robots.txt": { body: "" }, [C21_LIST]: { status: 403, body: "<h1>Access Denied</h1>" } });
  assert.equal((await checkSources(HOME, { fetch: blocked, sites: [site("century21")] }))[0].verdict, "blocked");
  const challenge = fakeFetch({ "https://www.century21.com/robots.txt": { body: "" }, [C21_LIST]: { body: "<title>Just a moment...</title>" } });
  assert.equal((await checkSources(HOME, { fetch: challenge, sites: [site("century21")] }))[0].verdict, "blocked");
  const other = fakeFetch({
    "https://www.century21.com/robots.txt": { body: "" },
    [C21_LIST]: { body: `<a href="/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC">608</a>` },
    [C21_HOME]: { body: listingPage("608 Sample St NE, Fixture Falls, WA 98000", 420_000) },
  });
  const [row] = await checkSources(HOME, { fetch: other, sites: [site("century21")] });
  assert.equal(row.verdict, "not-this-home");
  assert.match(row.why, /older listing/);
  const nophotos = fakeFetch({
    "https://www.century21.com/robots.txt": { body: "" },
    [C21_LIST]: { body: `<a href="/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC">608</a>` },
    [C21_HOME]: { body: listingPage("608 Sample St NE, Fixture Falls, WA 98000", 549_000, 0) },
  });
  assert.equal((await checkSources(HOME, { fetch: nophotos, sites: [site("century21")] }))[0].verdict, "no-photos");
});

test("sources check: a redirect is followed here, each hop checked: another site, plain http or another port is never asked", async () => {
  for (const [to, words] of [
    ["https://elsewhere.example/list", /another site \(elsewhere\.example\)/],
    ["http://www.century21.com/homes/list/zip/wa/98000", /a plain http address/],
    ["https://www.century21.com:8443/homes/list/zip/wa/98000", /another port \(8443\)/],
  ] as const) {
    const fetch = fakeFetch({ "https://www.century21.com/robots.txt": { body: "" }, [C21_LIST]: { location: to } });
    const [row] = await checkSources(HOME, { fetch, sites: [site("century21")] });
    assert.equal(row.verdict, "failed", to);
    assert.match(row.why, words);
    assert.deepEqual(fetch.asked, ["https://www.century21.com/robots.txt", C21_LIST], to);
  }
});

test("sources check: a redirect on the site to a path its robots.txt disallows is never asked", async () => {
  const fetch = fakeFetch({
    "https://www.century21.com/robots.txt": { body: "User-agent: *\nDisallow: /search\n" },
    [C21_LIST]: { location: "/search?zip=98000" },
  });
  const [row] = await checkSources(HOME, { fetch, sites: [site("century21")] });
  assert.equal(row.verdict, "robots");
  assert.match(row.why, /sent the reader to \/search, which its robots\.txt asks readers not to open/);
  assert.deepEqual(fetch.asked, ["https://www.century21.com/robots.txt", C21_LIST]);
});

test("sources check: a redirect on the site to an allowed path is followed, and counted", async () => {
  const fetch = fakeFetch({
    "https://www.century21.com/robots.txt": { body: "" },
    [C21_LIST]: { status: 301, location: `${C21_LIST}/` },
    [`${C21_LIST}/`]: { body: `<a href="/homes/detail/wa/fixture-falls/608-sample-st-ne/lid-P00800000ABC">608</a>` },
    [C21_HOME]: { body: listingPage("608 Sample St NE, Fixture Falls, WA 98000", 549_000) },
  });
  const [row] = await checkSources(HOME, { fetch, sites: [site("century21")] });
  assert.equal(row.verdict, "works", row.why);
  assert.equal(row.requests, 3);
  assert.ok(row.requests <= MAX_REQUESTS);
});

test("sources check: a page that keeps redirecting stops after two hops", async () => {
  const fetch = fakeFetch({
    "https://www.century21.com/robots.txt": { body: "" },
    [C21_LIST]: { location: "/a" },
    "https://www.century21.com/a": { location: "/b" },
    "https://www.century21.com/b": { location: "/c" },
  });
  const [row] = await checkSources(HOME, { fetch, sites: [site("century21")] });
  assert.equal(row.verdict, "failed");
  assert.match(row.why, /redirected too many times/);
  assert.ok(!fetch.asked.includes("https://www.century21.com/c"));
});

test("sources check: robots.txt sent to another site is unreadable, and nothing else is asked; on its own site it is followed", async () => {
  const away = fakeFetch({ "https://www.century21.com/robots.txt": { location: "https://cdn.elsewhere.example/robots.txt" } });
  const [row] = await checkSources(HOME, { fetch: away, sites: [site("century21")] });
  assert.equal(row.verdict, "robots");
  assert.match(row.why, /another site \(cdn\.elsewhere\.example\)/);
  assert.deepEqual(away.asked, ["https://www.century21.com/robots.txt"]);
  const moved = fakeFetch({
    "https://www.century21.com/robots.txt": { location: "/robots-2.txt" },
    "https://www.century21.com/robots-2.txt": { body: "User-agent: *\nDisallow: /homes/list/\n" },
  });
  assert.equal((await checkSources(HOME, { fetch: moved, sites: [site("century21")] }))[0].verdict, "robots");
  assert.deepEqual(moved.asked, ["https://www.century21.com/robots.txt", "https://www.century21.com/robots-2.txt"]);
});

test("sources check: the MLS sites need the number, and are asked once with it", async () => {
  const without = fakeFetch({});
  assert.equal((await checkSources(HOME, { fetch: without, sites: [site("pnwresidences")] }))[0].verdict, "needs-mls");
  assert.equal(without.asked.length, 0);
  const url = "https://www.pnwresidences.com/property-search/detail/69/2571668/608-sample-st-ne-fixture-falls-wa-98000/";
  const fetch = fakeFetch({ "https://www.pnwresidences.com/robots.txt": { status: 404 }, [url]: { body: listingPage("608 Sample St NE, Fixture Falls, WA 98000", 549_000) } });
  const [row] = await checkSources(WITH_MLS, { fetch, sites: [site("pnwresidences")] });
  assert.equal(row.verdict, "works", row.why);
  assert.equal(row.requests, 1);
});

test("sources check: Estately tries a second spelling only when the first is not there; sites with no way are never asked", async () => {
  const fetch = fakeFetch({ "https://www.estately.com/robots.txt": { body: "" } });
  const rows = await checkSources(HOME, { fetch, sites: [site("estately"), site("homes"), site("windermere")] });
  assert.equal(rows[0].verdict, "not-found");
  assert.equal(rows[0].requests, 2);
  assert.equal(rows[1].verdict, "no-way");
  assert.equal(rows[2].verdict, "no-way");
  assert.ok(fetch.asked.every((u) => new URL(u).hostname === "www.estately.com"));
});

test("sources check: an error or a timeout is said, and the next site is still asked", async () => {
  const timeout = Object.assign(new Error("slow"), { name: "TimeoutError" });
  const fetch = fakeFetch({ "https://www.century21.com/robots.txt": { body: "" }, [C21_LIST]: timeout, "https://www.estately.com/robots.txt": { body: "" } });
  const rows = await checkSources(HOME, { fetch, sites: [site("century21"), site("estately")] });
  assert.equal(rows[0].verdict, "failed");
  assert.match(rows[0].why, /too long/);
  assert.equal(rows[1].verdict, "not-found");
});

test("sources check: past the 45 seconds, the sites left are not asked", async () => {
  let clock = 0;
  const fetch = fakeFetch({ "https://www.estately.com/robots.txt": { body: "" } });
  const slow: SourceFetch = async (url, options) => {
    clock += 30_000;
    return fetch(url, options);
  };
  const rows = await checkSources(HOME, { fetch: slow, now: () => clock, sites: [site("estately"), site("century21")] });
  assert.equal(rows[1].verdict, "out-of-time");
  assert.ok(!fetch.asked.some((u) => u.includes("century21")));
});

test("sources check: every site's own host only, all of them in one go", async () => {
  const fetch = fakeFetch({});
  const rows = await checkSources(WITH_MLS, { fetch });
  assert.equal(rows.length, SOURCE_SITES.length);
  const hosts = new Set(SOURCE_SITES.map((s) => s.host));
  assert.ok(fetch.asked.every((u) => hosts.has(new URL(u).hostname)), fetch.asked.join(" "));
  for (const r of rows) assert.ok(r.requests <= MAX_REQUESTS, `${r.id}: ${r.requests}`);
});
