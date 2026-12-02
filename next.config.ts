import type { NextConfig } from "next";

/**
 * Vercel also serves every build under its own names (the production one at flip-nu-five.vercel.app, each preview at
 * an address of its own). Under any host ending in ".vercel.app" every answer carries "X-Robots-Tag: noindex", so the
 * same pages under another name never compete with https://www.renoflip.app in a search result (lib/seo/site.ts).
 *
 * Written as a rule that matches those hosts (`has`), never as "any host but ours": whatever a router makes of it, it
 * cannot put "noindex" on www.renoflip.app or renoflip.app, neither of which ends in ".vercel.app". It keeps nobody
 * out: it is a note to crawlers. (lib/seo/site.test.mts holds this pattern against VERCEL_HOSTS there.)
 */
const VERCEL_HOSTS = ".*\\.vercel\\.app";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: VERCEL_HOSTS }],
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
    ];
  },
};

export default nextConfig;
