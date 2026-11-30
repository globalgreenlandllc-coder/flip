import { zipsFromParams } from "../finder/start";
import { prefillFromParams } from "../listing/prefill";

/**
 * What a visitor was on the way to when the sign-in page stopped them, so the sign pages can say what opens next
 * ("Sign in and your listing opens."). It is read from the validated place to return to and from nothing else:
 * lib/auth/return-to.ts returnTo has already turned `redirect_url` into a path on this site, or null.
 *
 *   listing   the analysis page with a listing handed over: the landing page's link box (link=), or the browser
 *             button's hand-off (listing=). The same rule the page itself reads them by (app/app/analyze/page.tsx
 *             startLink, lib/listing/prefill.ts): an http(s) address of at most 2,000 characters, no spaces.
 *   home      the analysis page with a home handed over by the deal finder (from=finder), when the page's own reader
 *             takes it (lib/listing/prefill.ts prefillFromParams: an address and a price): it opens filled in.
 *   zips      the deal finder with zip codes handed over (zips=), as the finder itself reads them
 *             (lib/finder/start.ts zipsFromParams): at least one five-digit code.
 *   analyze   the analysis page with nothing handed over.
 *   find      the deal finder with nothing handed over.
 *   null      anywhere else, or nowhere.
 */
export type Arrival = "listing" | "home" | "zips" | "analyze" | "find" | null;

const isLink = (v: string | null) => typeof v === "string" && v.length <= 2_000 && /^https?:\/\/\S+$/i.test(v);

export function arrival(to: string | null): Arrival {
  // The place has been validated already (returnTo); what is not a path on this site is turned away here all the same.
  if (!to || !to.startsWith("/") || to.startsWith("//") || to.startsWith("/\\")) return null;
  const base = "http://this.site";
  let url: URL;
  try {
    url = new URL(to, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  const path = url.pathname.replace(/\/+$/, "");
  const q = url.searchParams;
  if (path === "/app/analyze") {
    // A home from the deal finder is filled in only if the page itself would take it (an address and a price it
    // finds sane): asked of the page's own reader, not guessed.
    if (q.get("from") === "finder") return prefillFromParams(Object.fromEntries(q)) ? "home" : "analyze";
    return isLink(q.get("link")) || isLink(q.get("listing")) ? "listing" : "analyze";
  }
  if (path === "/app/find") return zipsFromParams({ zips: q.get("zips") ?? undefined }) ? "zips" : "find";
  return null;
}

/**
 * The sentence for it, on the sign-in page ("Sign in and …") or the sign-up page ("Create your account and …").
 * `finder`: whether this deployment has the deal finder at all (real sold prices connected); without it nothing is
 * said about one.
 *
 * Each sentence says only what is certain from the address. For a listing or a home it says that it opens, and
 * nothing about whether an analysis runs: that is not this page's to know. A link pressed in the workspace leaves a
 * short-lived note that starts the analysis when the page opens (lib/finder/hand-off.ts), and a person whose session
 * had run out arrives here with that note still in their browser. For zip codes the finder searches nothing by
 * itself (components/finder: no search on opening, and it says what a search will use before it runs), so that is
 * said.
 */
export function arrivalWords(kind: Arrival, page: "sign-in" | "sign-up", finder: boolean): string | null {
  const first = page === "sign-in" ? "Sign in" : "Create your account";
  switch (kind) {
    case "listing":
      return `${first} and your listing opens.`;
    case "home":
      return `${first} and the home you picked opens, filled in.`;
    case "analyze":
      return `${first} and the analysis page opens: paste a listing link or add photos there.`;
    case "zips":
      return finder ? `${first} and Find deals opens with your ZIP codes filled in. Nothing is searched until you press the button there.` : null;
    case "find":
      return finder ? `${first} and Find deals opens: pick your ZIP codes and a price range there.` : null;
    default:
      return null;
  }
}
