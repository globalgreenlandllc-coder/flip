import type { MetadataRoute } from "next";
import { sitemapEntries } from "@/lib/seo/site";

/**
 * /sitemap.xml: the published public pages (lib/seo/site.ts PUBLIC_PAGES) and nothing else, each by its canonical
 * address with the day its content last changed. It never reads the database, so no account, deal or report can be in it.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries();
}
