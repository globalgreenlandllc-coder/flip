/**
 * RenoFlip described to search engines as structured data (JSON-LD), kept small and true (the SEO brief of 2026-12-01):
 *   - Organization and WebSite: the name, the address, the mark, the contact address the policy pages give, and the
 *     business' legal name only when the project names one (FLIP_LEGAL_NAME, lib/legal.ts). No street address, no
 *     founders, no profiles on other sites, no ratings and no reviews: RenoFlip publishes none.
 *   - WebApplication, on the home page: what it is, and what can be bought, only while it CAN be bought (the same
 *     `onSale` as the pricing cards) and at the prices the server charges (lib/plans). The free first analysis is not
 *     an offer of the whole application for nothing, so it is not written as a price of 0. Google's own software
 *     result also asks for ratings or reviews; with none to show, that result is not expected, and none is invented.
 *   - BreadcrumbList, on a page under the home page, matching the line the page shows.
 *
 * Every entity has a fixed id on the site's own address, so the pages agree on which thing they mean.
 *
 * Pure. `serializeJsonLd` is what makes the text safe inside a <script>: "<", ">" and "&" are written as escapes, so
 * no value (a business name from a setting, say) can close the tag or open another.
 */
import { SITE_NAME, SITE_ORIGIN, canonical } from "./site";

export const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;
export const WEBSITE_ID = `${SITE_ORIGIN}/#website`;
export const APP_ID = `${SITE_ORIGIN}/#app`;
/** The mark (public/brand/renoflip-mark.svg: the same drawing as the icon and the logo). */
export const LOGO_URL = `${SITE_ORIGIN}/brand/renoflip-mark.svg`;

type Node = Record<string, unknown>;

/** JSON for a <script type="application/ld+json">: no character that could end the script or start markup. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function organizationNode(o: { contact: string; legalName: string | null }): Node {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: SITE_NAME,
    ...(o.legalName ? { legalName: o.legalName } : {}),
    url: `${SITE_ORIGIN}/`,
    logo: { "@type": "ImageObject", url: LOGO_URL },
    email: o.contact,
  };
}

export function websiteNode(): Node {
  return { "@type": "WebSite", "@id": WEBSITE_ID, url: `${SITE_ORIGIN}/`, name: SITE_NAME, inLanguage: "en", publisher: { "@id": ORGANIZATION_ID } };
}

/** A price in cents as schema.org writes it: "12.00". */
export function schemaPrice(cents: number): string {
  return (cents / 100).toFixed(2);
}

export interface AppOffers {
  /** A single listing analysis: its price in cents and the full analyses it gives. */
  report: { priceCents: number; analyses: number };
  /** The monthly plan: its price in cents and the full analyses in each billing cycle. */
  plan: { priceCents: number; analyses: number };
}

/** The application; `offers` only while buying is open to everyone (null: nothing is said about prices). */
export function appNode(o: { description: string; offers: AppOffers | null }): Node {
  const each = (n: number) => (n === 1 ? "1 full listing analysis" : `${n} full listing analyses`);
  return {
    "@type": "WebApplication",
    "@id": APP_ID,
    name: SITE_NAME,
    url: `${SITE_ORIGIN}/`,
    description: o.description,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: "en",
    publisher: { "@id": ORGANIZATION_ID },
    ...(o.offers
      ? {
          offers: [
            { "@type": "Offer", name: "Single listing analysis", description: `${each(o.offers.report.analyses)}, bought once.`, price: schemaPrice(o.offers.report.priceCents), priceCurrency: "USD", url: canonical("/pricing") },
            { "@type": "Offer", name: "Monthly plan", description: `${each(o.offers.plan.analyses)} in each monthly billing cycle.`, price: schemaPrice(o.offers.plan.priceCents), priceCurrency: "USD", url: canonical("/pricing") },
          ],
        }
      : {}),
  };
}

/** The line "RenoFlip / Pricing" as a BreadcrumbList: the home page first, then each step by its canonical address. */
export function breadcrumbNode(steps: { name: string; path: string }[]): Node {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [{ name: SITE_NAME, path: "/" }, ...steps].map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.name, item: canonical(s.path) })),
  };
}

/**
 * An article written by RenoFlip (a guide, the methodology): its headline, what it is about, the day it was first
 * published and the day its content last changed (the page's own `changed`, lib/seo/site.ts), by its canonical address.
 * The author is RenoFlip itself, as an organisation: no person is named, because no named author or reviewer wrote it.
 */
export function articleNode(o: { path: string; headline: string; description: string; published: string; modified: string }): Node {
  const url = canonical(o.path);
  return {
    "@type": "Article",
    "@id": `${url}#article`,
    headline: o.headline,
    description: o.description,
    datePublished: o.published,
    dateModified: o.modified,
    inLanguage: "en",
    mainEntityOfPage: url,
    author: { "@type": "Organization", "@id": ORGANIZATION_ID, name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    publisher: { "@type": "Organization", "@id": ORGANIZATION_ID, name: SITE_NAME, url: `${SITE_ORIGIN}/`, logo: { "@type": "ImageObject", url: LOGO_URL } },
  };
}

/** One document for a page: its nodes under one @context. */
export function graph(nodes: Node[]): Node {
  return { "@context": "https://schema.org", "@graph": nodes };
}
