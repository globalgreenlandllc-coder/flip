import type { MetadataRoute } from "next";
import { robotsRules } from "@/lib/seo/site";

/**
 * /robots.txt (lib/seo/site.ts robotsRules). Production: the public pages may be read, the workspace and the API (both
 * behind sign-in) are left alone, and the sitemap is named. Any other deployment turns every crawler away. Worked out
 * when the site is built: it depends on the deployment alone, never on a request.
 */
export default function robots(): MetadataRoute.Robots {
  return robotsRules();
}
