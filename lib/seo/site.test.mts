import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { HOME_TITLE, NOT_FOR_SEARCH, OWN_HOSTS, PRODUCTION_ALIAS, PUBLIC_PAGES, SHARE_IMAGE, SITE_ORIGIN, VERCEL_HOSTS, canonical, footerPages, homeDescription, isPublished, metadataOrigin, pageMetadata, publicPage, publicTitle, robotsRules, searchable, siteRobots, sitemapEntries, type PublicPage } from "./site.ts";
import { APP_ID, ORGANIZATION_ID, WEBSITE_ID, appNode, articleNode, breadcrumbNode, graph, organizationNode, schemaPrice, serializeJsonLd, websiteNode } from "./json-ld.ts";
import { wholeLines } from "./whole-lines.ts";
import { LEGAL } from "../legal.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");
const pageFile = (path: string) => join("app", path === "/" ? "" : path.slice(1), "page.tsx");
/** Every file under a folder, by its path from the project's root. */
function filesUnder(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]));
}
/** The pages that are the site itself: never a draft, and with no guard to make them one. */
const ALWAYS = ["/", "/terms", "/privacy", "/refunds"];

test("the site is known by its www address, and only Production may be indexed", () => {
  assert.equal(SITE_ORIGIN, "https://www.renoflip.app");
  assert.deepEqual([...OWN_HOSTS], ["www.renoflip.app", "renoflip.app"]);
  assert.equal(searchable({ VERCEL_ENV: "production" }), true);
  for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { VERCEL_ENV: "Production" }, { VERCEL_ENV: "" }, { NODE_ENV: "production" }]) assert.equal(searchable(env), false, JSON.stringify(env));
  assert.deepEqual(siteRobots({ VERCEL_ENV: "production" }), { index: true, follow: true });
  assert.deepEqual(siteRobots({ VERCEL_ENV: "preview" }), { index: false, follow: false });
  assert.deepEqual(siteRobots({}), { index: false, follow: false });
  // A page anyone can open but that is not for search: out of the index, its links still followed.
  assert.deepEqual(NOT_FOR_SEARCH, { index: false, follow: true });
});

test("Vercel's own names for a build say noindex, by a rule that can never match the site's own hosts", () => {
  const rule = new RegExp(`^(?:${VERCEL_HOSTS})$`);
  for (const host of [PRODUCTION_ALIAS, "flip-git-some-branch-gutters.vercel.app", "flip-abc123.vercel.app"]) assert.ok(rule.test(host), host);
  for (const host of [...OWN_HOSTS, "accounts.renoflip.app", "clerk.renoflip.app", "localhost", "vercel.app.evil.example", "renoflip.app.vercel.app.evil.example"]) assert.ok(!rule.test(host), host);
  // next.config.ts types the pattern again (it is read before the app's code): the two are one pattern, used as a
  // rule that MATCHES those hosts (`has`), never as "every host but ours" (`missing`).
  const config = read("next.config.ts");
  const typed = /const VERCEL_HOSTS = ("(?:[^"\\]|\\.)*");/.exec(config);
  assert.ok(typed, "next.config.ts names no VERCEL_HOSTS");
  assert.equal(JSON.parse(typed[1]), VERCEL_HOSTS);
  assert.ok(/has: \[\{ type: "host", value: VERCEL_HOSTS \}\]/.test(config) && !/\bmissing\s*:/.test(config), "the host rule is not a `has` rule on VERCEL_HOSTS");
  assert.ok(/key: "X-Robots-Tag", value: "noindex"/.test(config));
});

test("the sign pages and the workspace say noindex themselves", () => {
  for (const file of [join("app", "sign-in", "[[...sign-in]]", "page.tsx"), join("app", "sign-up", "[[...sign-up]]", "page.tsx")]) {
    assert.match(read(file), /export const metadata = \{ title: "[^"]+", robots: NOT_FOR_SEARCH \};/, file);
  }
  assert.match(read("app", "app", "layout.tsx"), /export const metadata = \{ robots: NOT_FOR_SEARCH \};/);
  // No page of the workspace sets a `robots` of its own, which would replace the layout's.
  for (const file of filesUnder(join("app", "app")).filter((f) => /\.tsx?$/.test(f) && f !== join("app", "app", "layout.tsx"))) assert.ok(!/\brobots\s*:/.test(read(file)), file);
});

test("relative addresses in a head resolve on the site in Production, on the preview's own name on a preview, else on this machine", () => {
  // Vercel's own guess of the production name (the bare domain) is never used: the www address is typed.
  assert.equal(metadataOrigin({ VERCEL_ENV: "production", VERCEL_URL: "flip-abc123.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "renoflip.app" }), "https://www.renoflip.app");
  assert.equal(metadataOrigin({ VERCEL_ENV: "preview", VERCEL_URL: "flip-abc123-gutters.vercel.app" }), "https://flip-abc123-gutters.vercel.app");
  assert.equal(metadataOrigin({}), "http://localhost:3000");
  // Not a host name: nothing is built on it.
  for (const bad of ["", "   ", "evil.example/path", "a b.example", "x.example?y", "javascript:alert(1)", "localhost", "-x.example", "x.example-", "x.example:8080", "https://x.example"]) assert.equal(metadataOrigin({ VERCEL_URL: bad }), "http://localhost:3000", bad);
});

test("a canonical address is on the www site, with no query, no fragment and no trailing slash", () => {
  assert.equal(canonical("/"), "https://www.renoflip.app/");
  assert.equal(canonical("/pricing"), "https://www.renoflip.app/pricing");
  assert.equal(canonical("/pricing/"), "https://www.renoflip.app/pricing");
  assert.equal(canonical("/guides/maximum-allowable-offer"), "https://www.renoflip.app/guides/maximum-allowable-offer");
  for (const bad of ["", "pricing", "//evil.example", "/pricing?utm_source=x", "/pricing#top", "/a b", "/a\\b", "https://evil.example/"]) assert.throws(() => canonical(bad), /not a page path/, bad);
});

test("robots.txt: Production lets the public pages be read and names the sitemap; anywhere else turns crawlers away", () => {
  const live = robotsRules({ VERCEL_ENV: "production" });
  assert.deepEqual(live, { rules: { userAgent: "*", allow: "/", disallow: ["/app/", "/api/"] }, sitemap: "https://www.renoflip.app/sitemap.xml" });
  // The sign pages are NOT turned away: they say "noindex" themselves, and a crawler must be able to read that.
  const turnedAway = ([] as string[]).concat(live.rules.disallow ?? []);
  for (const path of ["/sign-in", "/sign-up", "/pricing", "/terms", "/"]) assert.ok(!turnedAway.some((d) => path.startsWith(d)), path);
  for (const env of [{}, { VERCEL_ENV: "preview" }]) assert.deepEqual(robotsRules(env), { rules: { userAgent: "*", disallow: "/" } });
});

test("the public pages: each has a page in app/, a real day it changed, and one place in the list", () => {
  const paths = PUBLIC_PAGES.map((p) => p.path);
  assert.equal(new Set(paths).size, paths.length, "a path is listed twice");
  const today = new Date().toISOString().slice(0, 10);
  for (const p of PUBLIC_PAGES) {
    assert.match(p.path, /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/, p.path);
    // Never under the workspace or the API, which are a person's own and behind sign-in.
    assert.ok(!/^\/(app|api|sign-in|sign-up)(\/|$)/.test(p.path), p.path);
    assert.ok(existsSync(join(ROOT, pageFile(p.path))), `${p.path} has no page`);
    assert.match(p.changed, /^\d{4}-\d{2}-\d{2}$/, p.path);
    assert.equal(new Date(`${p.changed}T00:00:00Z`).toISOString().slice(0, 10), p.changed, `${p.path}: not a day`);
    assert.ok(p.changed <= today, `${p.path}: changed in the future`);
    assert.ok(p.label && p.intent && p.audience, p.path);
  }
  // The three policies are public pages too.
  for (const path of Object.values(LEGAL)) assert.ok(publicPage(path), path);
  assert.equal(publicPage("/app"), null);
  assert.equal(publicPage("/pricing")?.label, "Pricing");
});

test("the list is the whole of it: every page in app/ outside the workspace and the sign pages is a listed public page", () => {
  const pages = filesUnder("app")
    .filter((f) => /(^|\/)page\.tsx$/.test(f))
    .map((f) => `/${f.replace(/^app\/?/, "").replace(/\/?page\.tsx$/, "")}`)
    .filter((path) => !/^\/(app|api|sign-in|sign-up)(\/|$)/.test(path));
  assert.deepEqual([...pages].sort(), PUBLIC_PAGES.map((p) => p.path).sort(), "a public page is not in PUBLIC_PAGES (it would be indexable with no canonical address), or one listed is gone");
});

test("each public page names its own canonical address; a page that can be a draft guards its own publication", () => {
  for (const p of PUBLIC_PAGES) {
    const source = read(pageFile(p.path));
    // Its own path, said in so many words: `pageMetadata("/x"` or a PATH that is "/x" handed to pageMetadata.
    const own = source.includes(`pageMetadata("${p.path}"`) || (source.includes(`const PATH = "${p.path}";`) && source.includes("pageMetadata(PATH,"));
    assert.ok(own, `${p.path} does not name its own canonical address`);
    if (ALWAYS.includes(p.path)) {
      assert.equal(p.state, "published", `${p.path} is the site itself: never a draft`);
    } else {
      assert.ok(source.includes(`const PATH = "${p.path}";`) && source.includes("if (!isPublished(PATH)) notFound();"), `${p.path} does not answer 404 while it is a draft`);
    }
  }
  // The layout names none: a layout's canonical address would be inherited by every page under it.
  for (const layout of filesUnder("app").filter((f) => /(^|\/)layout\.tsx$/.test(f))) assert.ok(!/alternates\s*:/.test(read(layout)), `${layout} sets a canonical address`);
});

test("no page's own text links to a draft", () => {
  const sources = [...filesUnder("app"), ...filesUnder("components"), join("lib", "seo", "json-ld.ts")].filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
  /** The files that write a page's path as a link of their own (the footer and the bar read the list instead). */
  // A link written in so many words: href="/x", href={"/x"}, href={`/x?…`}, canonical("/x").
  const linking = (path: string) => sources.filter((f) => new RegExp(`(href=|canonical\\()\\{?["\`]${path}(["\`?#$]|\\$\\{)`).test(read(f)));
  // The search finds links where there are some: the published pages are linked from other files than their own.
  for (const path of ["/pricing", "/sample-property-analysis", "/house-flipping-calculator", "/renovation-cost-estimator", "/guides/maximum-allowable-offer", "/methodology"]) assert.ok(linking(path).some((f) => f !== pageFile(path)), `${path}: no link found (the search is broken)`);
  for (const p of PUBLIC_PAGES.filter((x) => x.state === "draft")) assert.deepEqual(linking(p.path), [], `${p.path} is a draft and is still linked`);
});

test("the sitemap is the published pages by their canonical addresses, and a draft is in none of it", () => {
  const entries = sitemapEntries();
  assert.deepEqual(entries.map((e) => e.url), PUBLIC_PAGES.filter((p) => p.state === "published").map((p) => `https://www.renoflip.app${p.path === "/" ? "/" : p.path}`));
  for (const e of entries) {
    assert.ok(e.url.startsWith("https://www.renoflip.app/"), e.url);
    assert.ok(!/[?#]/.test(e.url) && !/\/(app|api|sign-in|sign-up)(\/|$)/.test(new URL(e.url).pathname), e.url);
    assert.match(e.lastModified, /^\d{4}-\d{2}-\d{2}$/);
  }
  // Publishing and unpublishing, as far as the list decides it: a draft is in no sitemap and in no footer; published,
  // it is in both. (That its route answers 404 is its own guard's, and that nothing links to it is the test above's.)
  const base: PublicPage = { path: "/guides/washington-property-analysis", label: "Washington guide", intent: "x", audience: "y", state: "draft", changed: "2026-12-02", footer: true };
  const drafted = [...PUBLIC_PAGES, base];
  assert.equal(isPublished(base.path, drafted), false);
  assert.ok(!sitemapEntries(drafted).some((e) => e.url.endsWith(base.path)));
  assert.ok(!footerPages(drafted).some((p) => p.path === base.path));
  const published = [...PUBLIC_PAGES, { ...base, state: "published" as const }];
  assert.equal(isPublished(base.path, published), true);
  assert.ok(sitemapEntries(published).some((e) => e.url === `https://www.renoflip.app${base.path}` && e.lastModified === "2026-12-02"));
  assert.ok(footerPages(published).some((p) => p.path === base.path));
  // A path that is in no list is not published.
  assert.equal(isPublished("/nowhere"), false);
  // The footer links the pages written for search, and the policies keep their own row.
  assert.deepEqual(footerPages().map((p) => p.path), ["/pricing", "/sample-property-analysis", "/house-flipping-calculator", "/renovation-cost-estimator", "/guides/maximum-allowable-offer", "/methodology"]);
});

test("the home page's title and description are the approved ones, with the free part as it is enforced", () => {
  assert.equal(HOME_TITLE, "AI Property Investment & Renovation Analysis | RenoFlip");
  assert.equal(homeDescription(1), "Analyze property listings, estimate renovation costs, and compare potential profit and downside. Try one listing free. No credit card required.");
  assert.equal(homeDescription(3), "Analyze property listings, estimate renovation costs, and compare potential profit and downside. Try 3 listings free. No credit card required.");
  // Nothing free: nothing free is promised.
  assert.ok(!/free/i.test(homeDescription(0)));
  assert.equal(publicTitle("Pricing"), "Pricing | RenoFlip");
});

test("a public page's head: its own title, description and canonical address, and a share card that says the same", () => {
  const m = pageMetadata("/pricing", { title: "Pricing | RenoFlip", description: "What it costs." });
  assert.deepEqual(m.title, { absolute: "Pricing | RenoFlip" });
  assert.equal(m.description, "What it costs.");
  assert.deepEqual(m.alternates, { canonical: "https://www.renoflip.app/pricing" });
  const picture = { url: "/opengraph-image", width: 1200, height: 630, alt: "RenoFlip: know the numbers on a house before you offer" };
  assert.deepEqual(m.openGraph, { siteName: "RenoFlip", type: "website", url: "https://www.renoflip.app/pricing", title: "Pricing | RenoFlip", description: "What it costs.", images: [picture] });
  assert.deepEqual(m.twitter, { card: "summary_large_image", title: "Pricing | RenoFlip", description: "What it costs.", images: [picture] });
  // The picture is the one app/opengraph-image.tsx draws: its words and its size are that file's.
  const drawn = readFileSync(join(ROOT, "app", "opengraph-image.tsx"), "utf8");
  assert.ok(drawn.includes(`export const alt = "${SHARE_IMAGE.alt}";`) && drawn.includes(`export const size = { width: ${SHARE_IMAGE.width}, height: ${SHARE_IMAGE.height} };`), "the share picture's words or size changed");
  // It says nothing about indexing: the site's rule (Production only) stands.
  assert.equal(m.robots, undefined);
});

test("structured data: the organisation, the site and the application, with prices only while they can be paid", () => {
  const org = organizationNode({ contact: "info@renoflip.app", legalName: null });
  assert.deepEqual(org, { "@type": "Organization", "@id": ORGANIZATION_ID, name: "RenoFlip", url: "https://www.renoflip.app/", logo: { "@type": "ImageObject", url: "https://www.renoflip.app/brand/renoflip-mark.svg" }, email: "info@renoflip.app" });
  assert.ok(existsSync(join(ROOT, "public", "brand", "renoflip-mark.svg")), "the logo's file");
  assert.equal(organizationNode({ contact: "a@b.co", legalName: "Reno Flip LLC" }).legalName, "Reno Flip LLC");
  // Nothing RenoFlip does not publish: no address, founder, profile elsewhere, rating or review.
  for (const key of ["address", "founder", "sameAs", "aggregateRating", "review", "telephone"]) assert.ok(!(key in org), key);
  assert.deepEqual(websiteNode(), { "@type": "WebSite", "@id": WEBSITE_ID, url: "https://www.renoflip.app/", name: "RenoFlip", inLanguage: "en", publisher: { "@id": ORGANIZATION_ID } });

  const closed = appNode({ description: "What it is.", offers: null });
  assert.equal(closed["@id"], APP_ID);
  assert.ok(!("offers" in closed) && !("aggregateRating" in closed) && !("review" in closed));
  const open = appNode({ description: "What it is.", offers: { report: { priceCents: 1200, analyses: 1 }, plan: { priceCents: 7900, analyses: 20 } } });
  assert.deepEqual(open.offers, [
    { "@type": "Offer", name: "Single listing analysis", description: "1 full listing analysis, bought once.", price: "12.00", priceCurrency: "USD", url: "https://www.renoflip.app/pricing" },
    { "@type": "Offer", name: "Monthly plan", description: "20 full listing analyses in each monthly billing cycle.", price: "79.00", priceCurrency: "USD", url: "https://www.renoflip.app/pricing" },
  ]);
  // The free first analysis is never written as the application costing nothing.
  assert.ok(!(open.offers as { price: string }[]).some((o) => Number(o.price) === 0));
  assert.equal(schemaPrice(7900), "79.00");
  assert.equal(schemaPrice(1250), "12.50");

  assert.deepEqual(breadcrumbNode([{ name: "Pricing", path: "/pricing" }]), {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "RenoFlip", item: "https://www.renoflip.app/" },
      { "@type": "ListItem", position: 2, name: "Pricing", item: "https://www.renoflip.app/pricing" },
    ],
  });
  assert.deepEqual(graph([websiteNode()]), { "@context": "https://schema.org", "@graph": [websiteNode()] });
});

test("an article's structured data: RenoFlip the organisation as its author, its two days, its own address, and no person invented", () => {
  const a = articleNode({ path: "/guides/maximum-allowable-offer", headline: "A headline", description: "What it is about.", published: "2026-12-02", modified: "2026-12-05" });
  assert.deepEqual(a, {
    "@type": "Article",
    "@id": "https://www.renoflip.app/guides/maximum-allowable-offer#article",
    headline: "A headline",
    description: "What it is about.",
    datePublished: "2026-12-02",
    dateModified: "2026-12-05",
    inLanguage: "en",
    mainEntityOfPage: "https://www.renoflip.app/guides/maximum-allowable-offer",
    author: { "@type": "Organization", "@id": ORGANIZATION_ID, name: "RenoFlip", url: "https://www.renoflip.app/" },
    publisher: { "@type": "Organization", "@id": ORGANIZATION_ID, name: "RenoFlip", url: "https://www.renoflip.app/", logo: { "@type": "ImageObject", url: "https://www.renoflip.app/brand/renoflip-mark.svg" } },
  });
  for (const key of ["aggregateRating", "review", "reviewedBy", "editor"]) assert.ok(!(key in a), key);
  // The pages that carry one say the day they changed from the list (the sitemap's own day), not a day of their own.
  for (const path of ["/guides/maximum-allowable-offer", "/methodology"]) {
    const source = read(pageFile(path));
    assert.ok(source.includes("modified: changed") && source.includes("publicPage(PATH)?.changed"), `${path}: its dateModified is not the list's day`);
    const published = /const PUBLISHED = "(\d{4}-\d{2}-\d{2})";/.exec(source)?.[1];
    assert.ok(published && published <= (publicPage(path)?.changed ?? ""), `${path}: published after it last changed`);
  }
});

test("structured data is written so that no value can end the script or start markup", () => {
  const nasty = { name: `</script><script>alert(1)</script>`, legal: "A & B <b>", line: "a\u2028b\u2029c" };
  const text = serializeJsonLd(nasty);
  assert.ok(!/[<>&\u2028\u2029]/.test(text), text);
  assert.deepEqual(JSON.parse(text), nasty);
  // A business name from a setting goes through the same door.
  const page = serializeJsonLd(graph([organizationNode({ contact: "info@renoflip.app", legalName: "</script>" })]));
  assert.ok(!page.includes("</script>"));
});

test("cost lines in whole dollars add up to the total shown", () => {
  // The sample's market-ready level: rounding each line by itself would come to a dollar less than the rounded total.
  const lines = [410_000, 58_000, 6_960, 2_300, 30_521.25, 3_708.3333, 45_902.45];
  const whole = wholeLines(lines);
  assert.equal(whole.reduce((a, b) => a + b, 0), Math.round(lines.reduce((a, b) => a + b, 0)));
  assert.deepEqual(whole, [410_000, 58_000, 6_960, 2_300, 30_521, 3_708, 45_903]);
  for (let i = 0; i < lines.length; i++) assert.ok(Math.abs(whole[i] - lines[i]) < 1, String(i));
  assert.deepEqual(wholeLines([1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(wholeLines([0.5, 0.5]), [1, 0]);
  assert.deepEqual(wholeLines([]), []);
});
