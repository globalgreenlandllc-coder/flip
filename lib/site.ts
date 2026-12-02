/**
 * What the site calls itself: the headline of the landing page, the sign-in pages and the share card, and the share
 * card's title. One place, because it has to stay true of the deployment (the review of 2026-11-29): the deal finder
 * needs real sold prices (RentCast connected, lib/data/house-data.ts rentcastFromEnv), and a site without them finds
 * nothing, so its share title does not say "find".
 *
 * The headline is the owner's design concept's (2026-12-01), the same everywhere: "See the potential. Know the numbers."
 * (before, "Find the flip." where the deal finder can search and "Check the flip." where it cannot). It promises no
 * search. The home page's title (the browser tab, a search result and its shared link) is the owner's approved one
 * since 2026-12-02 and is kept with the rest of what search engines are told (lib/seo/site.ts HOME_TITLE): it promises
 * no search either. The short title below is what a shared link to a sign page or the workspace says, and alone says
 * which this deployment has.
 */
export interface SiteWords {
  /** The two lines of the headline. */
  lines: [string, string];
  /** The short form, for a shared link. */
  shortTitle: string;
}

export function siteWords(finder: boolean): SiteWords {
  return finder
    ? { lines: ["See the potential.", "Know the numbers."], shortTitle: "RenoFlip: find the flip, know the numbers" }
    : { lines: ["See the potential.", "Know the numbers."], shortTitle: "RenoFlip: check the flip, know the numbers" };
}
