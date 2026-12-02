/**
 * What search engines are told about RenoFlip (2026-12-02, the owner's SEO brief of 2026-12-01). One place for:
 *   - the address a public page is known by: https://www.renoflip.app, typed here and never read off a request (a Host
 *     header, a query, a preview's name or localhost is never a canonical address);
 *   - which deployment may be indexed: Production only (Vercel's VERCEL_ENV). A preview, a branch address, a
 *     developer's machine and the local stand say "noindex" and their robots.txt turns every crawler away;
 *   - the public pages: the ones written for search, by an allowlist (PUBLIC_PAGES). The sitemap is this list and
 *     nothing else: it never looks in the database, so no account, deal or report can end up in it;
 *   - the words a search result shows for the home page, with the free analyses' number that is enforced.
 *
 * What is NOT a way to keep a thing private: none of this. /app and /api are behind sign-in (proxy.ts); robots.txt and
 * "noindex" only say what a well-behaved crawler should leave out of its results.
 *
 * The pages that anyone can open but that are not for search (sign-in, sign-up) say "noindex" in their own head and are
 * NOT turned away in robots.txt: a crawler has to be able to read a page to see that line.
 *
 * Pure: nothing here reads a request or the database.
 */
import type { Metadata } from "next";

type Env = Record<string, string | undefined>;

export const SITE_NAME = "RenoFlip";
/** The address public pages are known by: the www one (the owner's brief; lib/billing reads FLIP_SITE_ORIGIN for the same). */
export const SITE_ORIGIN = "https://www.renoflip.app";
/**
 * The hosts the production build is meant to be read on. The bare renoflip.app answers by itself today (it is not
 * redirected to www yet: that is a hosting change with sign-in and payment addresses to check first), so it is left
 * indexable and every page on it names its www address as canonical.
 */
export const OWN_HOSTS = ["www.renoflip.app", "renoflip.app"] as const;
/**
 * Vercel's own names for a build: under any of them every answer carries "X-Robots-Tag: noindex" (next.config.ts, which
 * types this pattern again: it is read before the app's own code; a test holds the two together). The pattern can never
 * match one of OWN_HOSTS.
 */
export const VERCEL_HOSTS = ".*\\.vercel\\.app";
/** Vercel's name for the production build, which serves the same pages as the site: the one that must say "noindex". */
export const PRODUCTION_ALIAS = "flip-nu-five.vercel.app";

/** May this deployment be indexed? Production only. */
export function searchable(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production";
}

/**
 * What relative addresses in a page's head (the share picture, above all) are resolved on: the site's own address in
 * Production; on a preview, the preview's own (so its share picture loads from where it is); else this machine.
 * Canonical addresses never use this: they are built by `canonical`, on SITE_ORIGIN, everywhere.
 */
export function metadataOrigin(env: Env = process.env): string {
  if (searchable(env)) return SITE_ORIGIN;
  const preview = env.VERCEL_URL?.trim().toLowerCase();
  if (preview && /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(preview) && preview.includes(".")) return `https://${preview}`;
  return "http://localhost:3000";
}

/** A public page's one address: on SITE_ORIGIN, no query, no fragment, no trailing slash (the home page is "/"). */
export function canonical(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || /[?#\s\\]/.test(path)) throw new Error(`not a page path: ${path}`);
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return `${SITE_ORIGIN}${clean === "" ? "/" : clean}`;
}

/** "noindex" for a page that anyone can open but that is not for search (its links may still be followed). */
export const NOT_FOR_SEARCH: NonNullable<Metadata["robots"]> = { index: false, follow: true };

/** The whole site's default: indexable in Production, not anywhere else. */
export function siteRobots(env: Env = process.env): NonNullable<Metadata["robots"]> {
  return searchable(env) ? { index: true, follow: true } : { index: false, follow: false };
}

export type PageState = "published" | "draft";

export interface PublicPage {
  path: string;
  /** What a link to it says. */
  label: string;
  /** The one thing a person searching wants that this page is for. */
  intent: string;
  /** Who it is written for. */
  audience: string;
  /**
   * "published": served, in the sitemap, linked from the public pages' footer and bar. "draft": for a page still being
   * written: its route answers 404 (its own `isPublished` guard), it is in no sitemap, and the footer and the bar leave
   * it out. A test fails while any page's own text still links to a draft, so a page that others link to is unpublished
   * by taking those links out too. The home page and the three policies are never drafts (a test holds that).
   */
  state: PageState;
  /** The day its content last changed in a way a reader would notice (YYYY-MM-DD), by hand; never the build's time. */
  changed: string;
  /** Shown in the public pages' footer (the policies have their own row). */
  footer: boolean;
}

/**
 * The public pages, in the order the footer shows them. Adding a page here is what puts it in the sitemap; taking it out
 * (or making it a draft) is what removes it. A test holds this list against the pages in app/, both ways: every page
 * here exists, and every page in app/ outside the workspace and the sign pages is here.
 */
export const PUBLIC_PAGES: readonly PublicPage[] = [
  { path: "/", label: "Home", intent: "What RenoFlip is and how to try the first listing", audience: "Investors, agents and brokers, contractors", state: "published", changed: "2026-12-02", footer: false },
  { path: "/pricing", label: "Pricing", intent: "What RenoFlip costs after the free analysis", audience: "Anyone deciding whether to pay", state: "published", changed: "2026-12-02", footer: true },
  { path: "/sample-property-analysis", label: "Sample analysis", intent: "See a sample analysis, line by line, before creating an account", audience: "Anyone weighing the product", state: "published", changed: "2026-12-02", footer: true },
  { path: "/house-flipping-calculator", label: "Flip calculator", intent: "Work a flip's profit, offer limit and costs on your own numbers", audience: "Anyone running the numbers on a house", state: "published", changed: "2026-12-02", footer: true },
  { path: "/renovation-cost-estimator", label: "Renovation estimator", intent: "Price a flip's renovation job by job", audience: "Investors and contractors sizing the work", state: "published", changed: "2026-12-02", footer: true },
  { path: "/guides/maximum-allowable-offer", label: "Maximum offer guide", intent: "Understand the maximum allowable offer and the 70% rule", audience: "Investors learning to price an offer", state: "published", changed: "2026-12-02", footer: true },
  { path: "/methodology", label: "Methodology", intent: "How RenoFlip gets its numbers and what they cannot tell you", audience: "Anyone deciding whether to trust a result", state: "published", changed: "2026-12-02", footer: true },
  { path: "/terms", label: "Terms of Service", intent: "The terms of use", audience: "Customers", state: "published", changed: "2026-12-01", footer: false },
  { path: "/privacy", label: "Privacy Policy", intent: "What is collected and why", audience: "Customers", state: "published", changed: "2026-12-01", footer: false },
  { path: "/refunds", label: "Refund Policy", intent: "When a purchase is refunded", audience: "Customers", state: "published", changed: "2026-12-01", footer: false },
];

export function publicPage(path: string, pages: readonly PublicPage[] = PUBLIC_PAGES): PublicPage | null {
  return pages.find((p) => p.path === path) ?? null;
}

/** Is the page served? A draft is not (its route answers 404). */
export function isPublished(path: string, pages: readonly PublicPage[] = PUBLIC_PAGES): boolean {
  return publicPage(path, pages)?.state === "published";
}

export interface SitemapEntry {
  url: string;
  lastModified: string;
}

/** The sitemap: the published public pages, each by its canonical address, with the day its content last changed. */
export function sitemapEntries(pages: readonly PublicPage[] = PUBLIC_PAGES): SitemapEntry[] {
  return pages.filter((p) => p.state === "published").map((p) => ({ url: canonical(p.path), lastModified: p.changed }));
}

/** The footer's links to the pages written for search. */
export function footerPages(pages: readonly PublicPage[] = PUBLIC_PAGES): PublicPage[] {
  return pages.filter((p) => p.state === "published" && p.footer);
}

export interface RobotsRules {
  rules: { userAgent: string; allow?: string; disallow?: string | string[] };
  sitemap?: string;
}

/**
 * robots.txt. Production: everything public may be read; the workspace and the API (both behind sign-in) are left
 * alone, and the sitemap is named by its full address. Anywhere else: nothing may be read.
 */
export function robotsRules(env: Env = process.env): RobotsRules {
  if (!searchable(env)) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/", disallow: ["/app/", "/api/"] }, sitemap: `${SITE_ORIGIN}/sitemap.xml` };
}

/** The owner's approved home page title (the SEO brief, 2026-12-01). It promises no search, so it is true with or without the deal finder. */
export const HOME_TITLE = "AI Property Investment & Renovation Analysis | RenoFlip";

/**
 * The home page's description: the owner's approved sentence, with the free part said only as far as it is enforced
 * (`freeFirst`: the free full analyses per new account, lib/plans). One free: the approved words. None: nothing free
 * is promised.
 */
export function homeDescription(freeFirst: number): string {
  const what = "Analyze property listings, estimate renovation costs, and compare potential profit and downside.";
  if (freeFirst === 1) return `${what} Try one listing free. No credit card required.`;
  if (freeFirst > 1) return `${what} Try ${freeFirst} listings free. No credit card required.`;
  return `${what} No credit card required to create an account.`;
}

/** A public page's title as it stands in the tab and in a search result: "Pricing | RenoFlip". */
export function publicTitle(name: string): string {
  return `${name} | ${SITE_NAME}`;
}

/**
 * The share picture (app/opengraph-image.tsx: its address, its size and its words, which a test holds against that
 * file). Relative, so it loads from the deployment that serves the page (metadataOrigin).
 */
export const SHARE_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: "RenoFlip: know the numbers on a house before you offer" } as const;

/**
 * The head of a page written for search: its own title and description, its own canonical address, and a share card
 * that says the same. A page's `openGraph` replaces the layout's whole (Next merges only the top level), and with it
 * the share picture a page under the home page would have inherited, so the site's name, the kind and the picture are
 * all repeated here: one picture on every public page, the one app/opengraph-image.tsx draws.
 */
export function pageMetadata(path: string, o: { title: string; description: string }): Metadata {
  const url = canonical(path);
  return {
    title: { absolute: o.title },
    description: o.description,
    alternates: { canonical: url },
    openGraph: { siteName: SITE_NAME, type: "website", url, title: o.title, description: o.description, images: [{ ...SHARE_IMAGE }] },
    twitter: { card: "summary_large_image", title: o.title, description: o.description, images: [{ ...SHARE_IMAGE }] },
  };
}
