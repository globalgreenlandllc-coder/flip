import { zipsFromParams } from "../finder/start";

/**
 * What a visitor was on the way to when the sign-in page stopped them, so the sign pages can say what happens next
 * ("Sign in and your listing opens ready to analyze"). It is read from the validated place to return to and from
 * nothing else: lib/auth/return-to.ts returnTo has already turned `redirect_url` into a path on this site, or null.
 *
 *   listing   the analysis page with a listing handed over: the landing page's link box (link=), or the browser
 *             button's hand-off (listing=). The same rule the page itself reads them by (app/app/analyze/page.tsx
 *             startLink, lib/listing/prefill.ts): an http(s) address of at most 2,000 characters, no spaces.
 *   zips      the deal finder with zip codes handed over (zips=), as the finder itself reads them
 *             (lib/finder/start.ts zipsFromParams): at least one five-digit code.
 *   analyze   the analysis page with nothing handed over.
 *   find      the deal finder with nothing handed over.
 *   null      anywhere else, or nowhere.
 */
export type Arrival = "listing" | "zips" | "analyze" | "find" | null;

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
  if (path === "/app/analyze") return isLink(url.searchParams.get("link")) || isLink(url.searchParams.get("listing")) ? "listing" : "analyze";
  if (path === "/app/find") return zipsFromParams({ zips: url.searchParams.get("zips") ?? undefined }) ? "zips" : "find";
  return null;
}

/**
 * The sentence for it, on the sign-in page ("Sign in and …") or the sign-up page ("Create your account and …").
 * `finder`: whether this deployment has the deal finder at all (real sold prices connected); without it nothing is
 * said about one. Each sentence says only what the page it leads to does: the link or the zip codes are filled in,
 * and nothing is read, searched or spent until the button there is pressed.
 */
export function arrivalWords(kind: Arrival, page: "sign-in" | "sign-up", finder: boolean): string | null {
  const first = page === "sign-in" ? "Sign in" : "Create your account";
  switch (kind) {
    case "listing":
      return `${first} and your listing opens ready to analyze. Nothing runs until you press Analyze there.`;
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
