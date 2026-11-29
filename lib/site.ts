/**
 * What the site calls itself: the headline of the landing page, the sign-in pages and the share card, and the page
 * title. One place, because it has to stay true of the deployment (the review of 2026-11-29): the deal finder needs
 * real sold prices (RentCast connected, lib/data/house-data.ts rentcastFromEnv), and a site without them finds nothing,
 * so it does not say "find".
 */
export interface SiteWords {
  /** The two lines of the headline. */
  lines: [string, string];
  /** The browser tab and search result. */
  title: string;
  /** The short form, for a shared link. */
  shortTitle: string;
}

export function siteWords(finder: boolean): SiteWords {
  return finder
    ? { lines: ["Find the flip.", "Know the numbers."], title: "RenoFlip: find a house to flip and know the numbers before you offer", shortTitle: "RenoFlip: find the flip, know the numbers" }
    : { lines: ["Check the flip.", "Know the numbers."], title: "RenoFlip: check a house to flip and know the numbers before you offer", shortTitle: "RenoFlip: check the flip, know the numbers" };
}
