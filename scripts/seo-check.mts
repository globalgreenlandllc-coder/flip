/**
 * What a search engine would find, checked against a running site (2026-12-02, the owner's SEO brief):
 *
 *   npx tsx scripts/seo-check.mts https://www.renoflip.app        the live site
 *   npx tsx scripts/seo-check.mts http://localhost:3000            a local production build (VERCEL_ENV=production)
 *
 * It reads only public pages, signed out, a few requests each: robots.txt, the sitemap, every page the sitemap lists
 * (one answer of 200 with no redirect, one title, one description, one canonical address that is the page's own on
 * https://www.renoflip.app, no "noindex", one main heading, structured data that parses and carries no rating), the
 * pages that must NOT be indexed (the sign pages say "noindex"; the workspace is turned away in robots.txt and does not
 * answer a signed-out visitor with a page), and an address that does not exist (404, never the home page).
 *
 * It also asks for the home page and the pricing page as Google's crawler would (which is sent the page in pieces, not
 * held until the head is complete, as Bing's is), and looks for the head's lines in the document's head; and it fetches
 * the share picture itself.
 *
 * Vercel's own names must say "X-Robots-Tag: noindex" (next.config.ts): on a local build a page is asked for under
 * such a name and under the site's own; on the live site Vercel's production name is asked itself.
 *
 * It proves what is served. It does not prove that Google has read, indexed or ranked anything: that is Search Console's
 * to say. Exit code 0 when every check passes, 1 otherwise.
 */
import http from "node:http";
import https from "node:https";
import { OWN_HOSTS, PRODUCTION_ALIAS, PUBLIC_PAGES, SHARE_IMAGE, SITE_ORIGIN, canonical } from "../lib/seo/site.ts";

const origin = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\/[^/]+$/.test(origin)) {
  console.error("usage: tsx scripts/seo-check.mts <origin>   e.g. https://www.renoflip.app");
  process.exit(2);
}
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
// A crawler that waits for the whole page, as Bing's does: the head is complete in the first answer.
const UA = "Mozilla/5.0 (compatible; bingbot/2.0; RenoFlip seo-check)";
// A local build is asked as the real site would be (its own host's name), signed out (the local stand's stand-in
// sign-in reads this cookie; the real site has no such cookie and ignores it).
const BASE_HEADERS: Record<string, string> = local ? { host: OWN_HOSTS[0], cookie: "stand_user=none" } : {};

let failed = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && got !== undefined ? `\n       got: ${typeof got === "string" ? got : JSON.stringify(got)}` : ""}`);
}

/**
 * One request, never following a redirect. Made with node's own http client, not fetch: fetch will not send a Host
 * header of the caller's choosing, and a local build has to be asked as the real host would be.
 */
function get(path: string, headers: Record<string, string> = {}, base: string = origin): Promise<{ status: number; location: string | null; robotsHeader: string | null; type: string; text: string }> {
  const url = new URL(`${base}${path}`);
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(url, { method: "GET", headers: { "user-agent": UA, ...(base === origin ? BASE_HEADERS : {}), ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(", ") : v ?? null);
        // A picture's bytes are not text: only its size is kept.
        const body = Buffer.concat(chunks);
        const type = one(res.headers["content-type"]) ?? "";
        resolve({ status: res.statusCode ?? 0, location: one(res.headers.location), robotsHeader: one(res.headers["x-robots-tag"]), type, text: /^image\//.test(type) ? `(${body.length} bytes)` : body.toString("utf8") });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

const all = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1]);
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const head = (html: string) => ({
  titles: all(html, /<title>([^<]*)<\/title>/g).map(decode),
  descriptions: all(html, /<meta name="description" content="([^"]*)"/g).map(decode),
  canonicals: all(html, /<link rel="canonical" href="([^"]*)"/g),
  robots: all(html, /<meta name="robots" content="([^"]*)"/g),
  ogUrl: all(html, /<meta property="og:url" content="([^"]*)"/g),
  ogImage: all(html, /<meta property="og:image" content="([^"]*)"/g).map(decode),
  h1: all(html, /<h1[\s>]/g).length,
  jsonLd: all(html, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
});

// 1. robots.txt
const robots = await get("/robots.txt");
const robotsLines = robots.text.split(/\r?\n/).map((l) => l.trim());
check("robots.txt answers 200 as plain text", robots.status === 200 && robots.type.includes("text/plain"), [robots.status, robots.type]);
check("…it lets the public pages be read and leaves the workspace and the API alone", robotsLines.includes("Allow: /") && robotsLines.includes("Disallow: /app/") && robotsLines.includes("Disallow: /api/") && !robotsLines.includes("Disallow: /"), robotsLines);
check("…it does not turn the sign pages away (they say noindex themselves)", !robotsLines.some((l) => /^Disallow: \/sign-/.test(l)), robotsLines);
check(`…and names the sitemap at ${SITE_ORIGIN}/sitemap.xml`, robotsLines.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`), robotsLines);

// 2. The sitemap
const map = await get("/sitemap.xml");
const locs = all(map.text, /<loc>([^<]+)<\/loc>/g);
const mods = all(map.text, /<lastmod>([^<]+)<\/lastmod>/g);
const published = PUBLIC_PAGES.filter((p) => p.state === "published");
check("sitemap.xml answers 200 as XML", map.status === 200 && /xml/.test(map.type), [map.status, map.type]);
check("…it lists the published public pages by their canonical addresses, and nothing else", JSON.stringify(locs) === JSON.stringify(published.map((p) => canonical(p.path))), locs);
check("…nothing of the workspace, the API or the sign pages, no query, no other host", locs.every((u) => u.startsWith(`${SITE_ORIGIN}/`) && !/[?#]/.test(u) && !/\/(app|api|sign-in|sign-up)(\/|$)/.test(new URL(u).pathname)), locs);
check("…each with the day it last changed (never today's build time for all)", mods.length === locs.length && mods.every((m) => /^\d{4}-\d{2}-\d{2}/.test(m)) && JSON.stringify(mods.map((m) => m.slice(0, 10))) === JSON.stringify(published.map((p) => p.changed)), mods);

// 3. Every page the sitemap lists
const seenTitles = new Map<string, string>();
const seenDescriptions = new Map<string, string>();
const linked = new Set<string>();
for (const p of published) {
  const r = await get(p.path);
  const h = head(r.text);
  const own = canonical(p.path);
  check(`${p.path} answers 200 with no redirect`, r.status === 200 && !r.location, [r.status, r.location]);
  check(`${p.path}: one title, one description`, h.titles.length === 1 && h.titles[0].length > 10 && h.descriptions.length === 1 && h.descriptions[0].length > 50, { titles: h.titles, descriptions: h.descriptions });
  // The home page's address with and without its last "/" is one address (Next writes it without).
  check(`${p.path}: one canonical address, its own (${own})`, h.canonicals.length === 1 && (h.canonicals[0] === own || (p.path === "/" && `${h.canonicals[0]}/` === own)), h.canonicals);
  check(`${p.path}: indexable (no noindex in the head or the headers)`, !h.robots.some((x) => /noindex/i.test(x)) && !/noindex/i.test(r.robotsHeader ?? ""), { meta: h.robots, header: r.robotsHeader });
  check(`${p.path}: one main heading`, h.h1 === 1, h.h1);
  // The picture is asked for where the page says it is (on a local build, at the same path on this machine).
  const picture = h.ogImage.length === 1 ? new URL(h.ogImage[0]) : null;
  const pictureOk = picture !== null && picture.pathname === SHARE_IMAGE.url && (local || picture.origin === SITE_ORIGIN);
  const drawn = pictureOk ? await get(`${picture.pathname}${picture.search}`) : null;
  check(`${p.path}: one share picture, on the site, and it loads as a picture`, pictureOk && drawn !== null && drawn.status === 200 && /^image\/png/.test(drawn.type), { ogImage: h.ogImage, status: drawn?.status, type: drawn?.type });
  check(`${p.path}: no localhost, preview or prototype address in its head`, !/localhost|vercel\.app|chatgpt\.site/.test([...h.canonicals, ...h.ogUrl, ...(local ? [] : h.ogImage)].join(" ")) && h.ogUrl.length === 1 && (h.ogUrl[0] === own || `${h.ogUrl[0]}/` === own), { ogUrl: h.ogUrl, ogImage: h.ogImage });
  let parsed = true;
  const kinds: string[] = [];
  for (const block of h.jsonLd) {
    try {
      const data = JSON.parse(block);
      if (/aggregateRating|"review"/.test(JSON.stringify(data))) parsed = false;
      for (const node of (data["@graph"] ?? []) as { "@type": string }[]) kinds.push(node["@type"]);
    } catch {
      parsed = false;
    }
  }
  check(`${p.path}: structured data parses and carries no rating or review (${h.jsonLd.length} block${h.jsonLd.length === 1 ? "" : "s"})`, parsed, h.jsonLd.map((b) => b.slice(0, 120)));
  // A page under the home page that shows the line "RenoFlip / …" says the same as structured data.
  if (p.footer) check(`${p.path}: its breadcrumb line is in the structured data`, kinds.includes("BreadcrumbList") && /data-crumbs/.test(r.text), kinds);
  if (seenTitles.has(h.titles[0])) check(`${p.path}: its title is its own`, false, `same as ${seenTitles.get(h.titles[0])}: ${h.titles[0]}`);
  if (seenDescriptions.has(h.descriptions[0])) check(`${p.path}: its description is its own`, false, `same as ${seenDescriptions.get(h.descriptions[0])}`);
  seenTitles.set(h.titles[0], p.path);
  seenDescriptions.set(h.descriptions[0], p.path);
  // The links this page makes to OTHER pages (its own address does not count).
  for (const href of all(r.text, /<a[^>]+href="(\/[^"#?]*)/g)) {
    const to = href.length > 1 ? href.replace(/\/+$/, "") : href;
    if (to !== p.path) linked.add(to);
  }
}
check("every page in the sitemap is linked from another public page", published.every((p) => p.path === "/" || linked.has(p.path)), published.filter((p) => p.path !== "/" && !linked.has(p.path)).map((p) => p.path));

// 3b. As Google's crawler is answered: the page comes in pieces, and the head's lines must still be in the head.
for (const path of ["/", "/pricing"]) {
  const r = await get(path, { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" });
  const top = r.text.slice(0, Math.max(0, r.text.indexOf("</head>")));
  const h = head(r.text);
  const inHead = head(top);
  check(`${path} as Googlebot: one title, description, canonical and robots line in the whole answer`, h.titles.length === 1 && h.descriptions.length === 1 && h.canonicals.length === 1 && h.robots.length === 1 && !/noindex/i.test(h.robots[0]), { titles: h.titles.length, descriptions: h.descriptions.length, canonicals: h.canonicals, robots: h.robots });
  check(`${path} as Googlebot: …and they are in the document's head, not after it`, inHead.titles.length === 1 && inHead.canonicals.length === 1 && inHead.robots.length === 1, { titleInHead: inHead.titles.length, canonicalInHead: inHead.canonicals.length, robotsInHead: inHead.robots.length });
}

// 4. The home page says what RenoFlip is
const home = head((await get("/")).text);
const graph = home.jsonLd.flatMap((b) => (JSON.parse(b)["@graph"] ?? []) as { "@type": string; offers?: { price: string }[] }[]);
check("the home page describes the organisation, the site and the application", ["Organization", "WebSite", "WebApplication"].every((t) => graph.some((n) => n["@type"] === t)), graph.map((n) => n["@type"]));
check("…and any price in it is a real one (never 0)", graph.every((n) => !n.offers || n.offers.every((o) => Number(o.price) > 0)), graph.map((n) => n.offers));
// Prices are in the structured data exactly when the pricing page offers a way to buy (the same switch).
const pricing = (await get("/pricing")).text;
const canBuy = /data-pricing-buy=/.test(pricing);
const priced = graph.some((n) => Array.isArray(n.offers) && n.offers.length > 0);
check(`…and it names prices only while the pricing page has a way to buy (${canBuy ? "it has" : "it has none"} now)`, priced === canBuy, { canBuy, priced });

// 5. What must not be indexed
for (const path of ["/sign-in", "/sign-up"]) {
  const r = await get(path);
  const h = head(r.text);
  check(`${path} is open but says noindex, and is not in the sitemap`, r.status === 200 && h.robots.some((x) => /noindex/i.test(x)) && !locs.some((u) => new URL(u).pathname === path), { status: r.status, robots: h.robots });
}
for (const path of ["/app", "/app/deals", "/app/billing"]) {
  const r = await get(path);
  // The real site sends a signed-out visitor to sign in (a redirect) or refuses (401, 404): never a page. The local
  // stand has no sign-in in front of the workspace, so there the page's own "noindex" line is what is looked for.
  const noPage = r.status === 404 || r.status === 401 || (r.status >= 300 && r.status < 400);
  if (local && r.status === 200) check(`${path}: the workspace's own head says noindex (a local stand has no sign-in in front of it)`, head(r.text).robots.some((x) => /noindex/i.test(x)), head(r.text).robots);
  else check(`${path}: a signed-out visitor gets no page (a redirect to sign in, or 401 / 404)`, noPage, { status: r.status, location: r.location });
}
const api = await get("/api/v1/deals/find");
// 401 from the sign-in check; a local stand without it answers 405 to a GET (the route takes POST only): no data either way.
check("the API answers a signed-out request with no data (401)", api.status === 401 || (local && api.status === 405), api.status);

// 6. An address that does not exist
const missing = await get("/guides/this-page-does-not-exist");
check("a page that does not exist answers 404, not the home page", missing.status === 404 && !head(missing.text).canonicals.length, { status: missing.status, canonicals: head(missing.text).canonicals });

// 7. Vercel's own names for a build say noindex; the site's own never do.
if (local) {
  for (const host of [PRODUCTION_ALIAS, "flip-git-some-branch-gutters.vercel.app"]) {
    const r = await get("/pricing", { host });
    check(`served under ${host}: X-Robots-Tag noindex`, /noindex/i.test(r.robotsHeader ?? ""), r.robotsHeader);
  }
  for (const host of OWN_HOSTS) {
    const r = await get("/pricing", { host });
    check(`served under ${host}: no noindex header`, !r.robotsHeader, r.robotsHeader);
  }
} else if (origin === SITE_ORIGIN) {
  const r = await get("/pricing", {}, `https://${PRODUCTION_ALIAS}`);
  check(`https://${PRODUCTION_ALIAS} (Vercel's name for the same build) says X-Robots-Tag noindex`, r.status === 200 && /noindex/i.test(r.robotsHeader ?? ""), { status: r.status, header: r.robotsHeader });
} else console.log("skip Vercel's own names (the live site or a local build only)");

console.log(failed ? `\n${failed} FAILED` : "\nall ok");
process.exit(failed ? 1 : 0);
