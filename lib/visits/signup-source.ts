/**
 * Where an account first came from (2026-12-01, for advertising: "Sign-ups, check, and reflect them in admin"): the
 * campaign and the site of the visit the account was made on, kept as one fact per account (model SignupSource).
 *
 * Until now the admin's Traffic view guessed it each time ("Probably from…") from the visit rows of the device's day.
 * Those rows stay 400 days, but a guess made again and again is not a record: it moves when rows go. So for an account
 * made from SIGNUP_SOURCE_FROM on (when the Privacy Policy began to say so) it is worked out once, the same way, and
 * kept:
 *
 *   1. The account's first signed-in page counted no earlier than SIGNUP_MATCH_MS before the account was made and no
 *      later than MADE_WITHIN_MS after it: the page the person landed on once their account existed.
 *   2. That page's fingerprint is that device's day (lib/visits/visit.ts visitorId): its pages up to that one are the
 *      visit the account was made on, the pages seen signed out before signing up among them.
 *   3. The source of those pages, by the Traffic view's own rule (lib/admin/traffic.ts journeySource): the first page
 *      that carried campaign tags or a click id, else the first that came from another site (a sign-in service's own
 *      pages are not one), else the first.
 *
 * An account made before SIGNUP_SOURCE_FROM is never kept: the admin pages work it out again each time and say it as a
 * guess ("Probably from…"), as before.
 *
 * No such page: "not yet" while the account is new (its first page may still be on its way), "unknown" once it is
 * older than UNKNOWN_AFTER_MS (its visit was not kept).
 *
 * What is kept: the source's name, the campaign tags (none that looks like an address, a phone number or an id:
 * keptTag), which network's click id the link carried and whether it was a paid-only one, the other site's host, the
 * first page's path and time. Never an internet address, a fingerprint or a click id. A fingerprint can be another
 * person's on the same network with the same phone, so this stays what the device's visit says, not a proof.
 *
 * Pure: lib/visits/signup-source-store.ts reads the rows and writes the fact.
 */
import { SIGNUP_MATCH_MS, journeySource, referrerOf, type TrafficRow } from "../admin/traffic";
import { looksLikeAnId } from "./visit";

const HOUR = 3_600_000;
/** The first signed-in page must come within a day of the account being made to be the visit it was made on. */
export const MADE_WITHIN_MS = 24 * HOUR;
/** An account with no such page is "unknown" once it is two days old; before that its page may still come. */
export const UNKNOWN_AFTER_MS = 48 * HOUR;
/**
 * Kept only for accounts made from this moment on: the Privacy Policy says where an account came from is kept from
 * December 1, 2026, and an account made before was not told so. The owner may move it (later, never earlier than the
 * policy's change).
 */
export const SIGNUP_SOURCE_FROM = new Date("2026-12-01T00:00:00Z");

/** "December 1, 2026": the day keeping began, as the admin page says it (on UTC's clock, as the moment is set). */
export const SIGNUP_SOURCE_FROM_WORDS = SIGNUP_SOURCE_FROM.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Is this account's source kept (made on or after SIGNUP_SOURCE_FROM), or only worked out as a guess? */
export const keepsSource = (madeAt: Date) => madeAt.getTime() >= SIGNUP_SOURCE_FROM.getTime();

/** The fact as it is kept (model SignupSource, without the account and the time it was written). */
export interface SignupSourceFact {
  how: "visit" | "unknown";
  platform: string | null;
  label: string | null;
  ad: boolean;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  clickFrom: string | null;
  adClick: boolean;
  referrer: string | null;
  landingPath: string | null;
  firstSeenAt: Date | null;
}

export const UNKNOWN_SOURCE: SignupSourceFact = {
  how: "unknown",
  platform: null,
  label: null,
  ad: false,
  utmSource: null,
  utmMedium: null,
  utmCampaign: null,
  utmContent: null,
  clickFrom: null,
  adClick: false,
  referrer: null,
  landingPath: null,
  firstSeenAt: null,
};

/**
 * A campaign tag as kept with an account: at most 100 characters, and none that could be a person's: an "@" (an
 * address), an identifier (lib/visits/visit.ts looksLikeAnId), or seven digits or more in all, whatever is between them
 * (a phone number: "555-123-4567", "(555) 123 4567"). A name with a year or a short number in it is kept.
 */
export function keptTag(value: string | null): string | null {
  if (!value) return null;
  const text = value.trim().slice(0, 100);
  if (!text || text.includes("@") || looksLikeAnId(text) || (text.match(/\d/g) ?? []).length >= 7) return null;
  return text;
}

/** The earliest time and latest time the account's first signed-in page may have, to be the visit it was made on. */
export function signupWindow(madeAt: Date): { from: Date; to: Date } {
  return { from: new Date(madeAt.getTime() - SIGNUP_MATCH_MS), to: new Date(madeAt.getTime() + MADE_WITHIN_MS) };
}

/** Of the account's signed-in pages, the one the account was made on: the earliest inside the window, or none. */
export function signupPage<R extends Pick<TrafficRow, "createdAt" | "visitor" | "signedIn">>(signedInRows: R[], madeAt: Date): R | null {
  const { from, to } = signupWindow(madeAt);
  return [...signedInRows].filter((r) => r.signedIn && r.createdAt >= from && r.createdAt <= to).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null;
}

/**
 * The fact from the device's pages of that day (one fingerprint) and the account's first signed-in page among them:
 * the pages up to it are the visit. Pages after it are the person using the app, not where they came from.
 */
export function sourceFromVisit(devicePages: TrafficRow[], firstSignedIn: Pick<TrafficRow, "createdAt">): SignupSourceFact {
  const pages = devicePages.filter((r) => r.createdAt <= firstSignedIn.createdAt).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (pages.length === 0) return UNKNOWN_SOURCE;
  const source = journeySource(pages);
  // The page the source was read from: its tags and the other site, as that page had them (journeySource's own pick).
  const pick = pages.find((r) => r.utmSource || r.utmMedium || r.adClick || r.clickFrom) ?? pages.find((r) => referrerOf(r)) ?? pages[0];
  // A label written from a tag (a source the Traffic view has no name for) is a tag, and is kept only as a tag would be.
  const label = pick.utmSource && source.label === pick.utmSource ? keptTag(source.label) : source.label;
  return {
    how: "visit",
    platform: label ? source.platform : null,
    label,
    ad: source.ad,
    utmSource: keptTag(pick.utmSource),
    utmMedium: keptTag(pick.utmMedium),
    utmCampaign: keptTag(pick.utmCampaign),
    utmContent: keptTag(pick.utmContent),
    clickFrom: pick.clickFrom,
    adClick: pick.adClick,
    referrer: referrerOf(pick),
    landingPath: pages[0].path,
    firstSeenAt: pages[0].createdAt,
  };
}

/**
 * What to say for an account now: the visit's fact when its page is there, "unknown" once it is old enough that its
 * page will not come, and null (nothing yet) while it is new.
 */
export function factNow(page: Pick<TrafficRow, "createdAt"> | null, devicePages: TrafficRow[], madeAt: Date, now: Date): SignupSourceFact | null {
  if (page) return sourceFromVisit(devicePages, page);
  return now.getTime() - madeAt.getTime() > UNKNOWN_AFTER_MS ? UNKNOWN_SOURCE : null;
}

/**
 * The facts for many accounts at once, from their signed-in pages (any order, any account's) and the pages of the
 * devices those pages were seen on: what the store reads in two queries (lib/visits/signup-source-store.ts).
 */
export function factsFor(accounts: { id: string; createdAt: Date }[], signedIn: TrafficRow[], devicePages: TrafficRow[], now: Date): Map<string, SignupSourceFact | null> {
  const byUser = new Map<string, TrafficRow[]>();
  for (const r of signedIn) {
    if (!r.userId) continue;
    const list = byUser.get(r.userId);
    if (list) list.push(r);
    else byUser.set(r.userId, [r]);
  }
  const byDevice = new Map<string, TrafficRow[]>();
  for (const r of devicePages) {
    const list = byDevice.get(r.visitor);
    if (list) list.push(r);
    else byDevice.set(r.visitor, [r]);
  }
  const out = new Map<string, SignupSourceFact | null>();
  for (const a of accounts) {
    const page = signupPage(byUser.get(a.id) ?? [], a.createdAt);
    out.set(a.id, factNow(page, page ? (byDevice.get(page.visitor) ?? []) : [], a.createdAt, now));
  }
  return out;
}

/** A fact as the admin pages say it: "Facebook · “Decks Nov” · ad", "Direct", "google.com". Null: unknown. */
export function sourceWords(f: Pick<SignupSourceFact, "how" | "label" | "utmCampaign" | "ad"> | null): string | null {
  if (!f || f.how !== "visit" || !f.label) return null;
  return [f.label, f.utmCampaign ? `“${f.utmCampaign}”` : null, f.ad ? "ad" : null].filter(Boolean).join(" · ");
}
