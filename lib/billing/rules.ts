/**
 * Payments, the rules (2026-11-30). Stripe takes the money; RenoFlip keeps what Stripe's signed events say (webhook.ts)
 * and reads access from that record, never from a page a browser returned to.
 *
 * Pure: who is on the plan, who may buy, which addresses a checkout may come back to. No database, no network.
 */

export type StripeMode = "test" | "live";

/** The mode a secret key works in, read from its own prefix. Null: not a Stripe secret key. */
export function keyMode(key: string | undefined | null): StripeMode | null {
  const k = key?.trim() ?? "";
  if (/^(sk|rk)_live_/.test(k)) return "live";
  if (/^(sk|rk)_test_/.test(k)) return "test";
  return null;
}

/**
 * The statuses of a subscription that give the plan:
 *   active    paid up;
 *   trialing  RenoFlip offers no trial, but one given by hand in Stripe is honoured;
 *   past_due  a renewal failed and Stripe is still retrying it. No new month opens while it is unpaid: the person keeps
 *             what was left of the last month they paid for, for PAST_DUE_GRACE_MS after the failure at most. When
 *             Stripe gives up it moves the subscription to "canceled" (the owner's steps ask for that setting) or
 *             "unpaid", and access ends.
 * Everything else does not: incomplete, incomplete_expired, unpaid, canceled, paused.
 */
export const ACTIVE_STATUSES = ["active", "trialing", "past_due"] as const;
/** A subscription in one of these never comes back: a late event cannot revive it. */
export const ENDED_STATUSES = ["canceled", "incomplete_expired"] as const;

export const isActiveStatus = (status: string) => (ACTIVE_STATUSES as readonly string[]).includes(status);
export const isEndedStatus = (status: string) => (ENDED_STATUSES as readonly string[]).includes(status);

/**
 * How long past the end of a paid period a subscription still counts when no word of its renewal has come. Stripe's
 * event for a renewal normally lands within seconds; this covers a delivery that is late, and is short enough that a
 * record gone stale does not give the plan away for long.
 */
export const RENEWAL_GRACE_MS = 3 * 86_400_000;
/** How long after a failed renewal (or, when no failure is on record, after the unpaid month began) a past-due plan still gives what was left of the paid month. */
export const PAST_DUE_GRACE_MS = 3 * 86_400_000;

export interface Sub {
  id: string;
  userId: string;
  mode: StripeMode;
  stripeSubscriptionId: string;
  stripeCustomerId: string;
  status: string;
  stripePriceId: string | null;
  priceCents: number | null;
  periodStart: Date;
  periodEnd: Date;
  cancelAtPeriodEnd: boolean;
  revokedAt: Date | null;
  revokedFor: string | null;
  lastPaymentFailedAt: Date | null;
  /** A second plan of the same person: it gives nothing (webhook.ts), and is cancelled and refunded at Stripe. */
  duplicateOf: string | null;
  eventAt: Date;
}

/** Access taken back holds for the period it happened in: a later period, paid for again, is a new one. */
export const revoked = (s: Pick<Sub, "revokedAt" | "periodStart">) => s.revokedAt !== null && s.revokedAt.getTime() >= s.periodStart.getTime();

type Access = Pick<Sub, "status" | "periodStart" | "periodEnd" | "revokedAt"> & Partial<Pick<Sub, "cancelAtPeriodEnd" | "lastPaymentFailedAt" | "duplicateOf">>;

/**
 * Until when this subscription gives the plan, as far as what is kept says (ms). Past the paid month there are days
 * of grace for a renewal whose word is late, except for a plan cancelled at the end of its month, which simply ends
 * there; a past-due plan lasts until a few days after the failed payment.
 */
export function accessEnds(s: Access): number {
  // A few days after the failed payment (or, with no failure on record, after the unpaid month began), wherever the
  // billing month stands: the unpaid month itself gives nothing new (allowance.ts periodOf).
  if (s.status === "past_due") return (s.lastPaymentFailedAt ?? s.periodStart).getTime() + PAST_DUE_GRACE_MS;
  return s.periodEnd.getTime() + (s.cancelAtPeriodEnd ? 0 : RENEWAL_GRACE_MS);
}

/** Does this subscription give the plan now? */
export function subscriptionActive(s: Access, now: Date): boolean {
  return isActiveStatus(s.status) && !revoked(s) && !s.duplicateOf && now.getTime() < accessEnds(s);
}

/** The one that counts among a person's subscriptions: an active one, the one whose period ends last. */
export function activeSubscription<S extends Access>(subs: S[], now: Date): S | null {
  return subs.filter((s) => subscriptionActive(s, now)).sort((a, b) => b.periodEnd.getTime() - a.periodEnd.getTime())[0] ?? null;
}

/**
 * Who sees a way to buy.
 *   - No key, or a key that is not Stripe's: nobody.
 *   - A TEST key: admins only, marked "TEST MODE: no real money", whatever the switch says.
 *   - A LIVE key: everyone when the owner's switch "Selling" is on; admins alone while it is off.
 */
export function buying(o: { mode: StripeMode | null; selling: boolean; admin: boolean }): { allowed: boolean; test: boolean; public: boolean } {
  const open = o.mode === "live" && o.selling;
  return { allowed: o.mode !== null && (open || o.admin), test: o.mode === "test", public: open };
}

/** Twelve months after a purchase, to the day (UTC). */
export function creditExpiry(at: Date, months: number): Date {
  const d = new Date(at.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function originOf(value: string | undefined | null): string | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** The www / bare-domain sibling of an https origin (www.renoflip.app ↔ renoflip.app), never for a vercel.app name. */
function sibling(origin: string): string | null {
  const u = new URL(origin);
  if (u.protocol !== "https:" || u.hostname.endsWith(".vercel.app") || LOOPBACK.has(u.hostname)) return null;
  const host = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
  return host.includes(".") ? `https://${host}${u.port ? `:${u.port}` : ""}` : null;
}

/**
 * The addresses of this site a checkout or the billing portal may send the person back to, the main one first:
 * FLIP_SITE_ORIGIN when the project sets it (the address people use, e.g. https://www.renoflip.app), Vercel's own
 * names for the deployment (the production address, and its www / bare-domain sibling: the one redirects to the
 * other, and people are on whichever it redirects to; this deployment's own; the branch's) and whatever the project
 * lists in FLIP_BILLING_ORIGINS. Nothing a request says about itself is ever added to this list.
 */
export function siteOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const site = originOf(env.FLIP_SITE_ORIGIN);
  const production = originOf(env.VERCEL_PROJECT_PRODUCTION_URL);
  const named = [site, production, production ? sibling(production) : null, site ? sibling(site) : null, ...(env.FLIP_BILLING_ORIGINS ?? "").split(/[\s,]+/).map(originOf), originOf(env.VERCEL_BRANCH_URL), originOf(env.VERCEL_URL)].filter((o): o is string => o !== null);
  // Only https, except this machine itself.
  return [...new Set(named.filter((o) => o.startsWith("https://") || LOOPBACK.has(new URL(o).hostname)))];
}

/**
 * The address Stripe is to send its events to: on the site's main origin (FLIP_SITE_ORIGIN first). It must be the
 * exact address people's browsers end up on, because Stripe does not follow a redirect.
 */
export function webhookAddress(env: Record<string, string | undefined> = process.env): string | null {
  const main = siteOrigins(env)[0];
  return main ? `${main}/api/billing/stripe-webhook` : null;
}

/**
 * The origin to build return addresses from: the request's own when it is one of the site's (so a person on a
 * preview comes back to the preview), else the site's main one. On a machine with no Vercel names at all (a
 * developer's, the local stand) the request's own loopback address stands: nobody else's site is ever "localhost".
 * Null: this deployment does not know its own address, and nothing is started.
 */
export function returnOrigin(requestOrigin: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  const allowed = siteOrigins(env);
  const asked = originOf(requestOrigin);
  if (asked && allowed.includes(asked)) return asked;
  if (asked && allowed.length === 0 && LOOPBACK.has(new URL(asked).hostname)) return asked;
  return allowed[0] ?? null;
}

/** May this browser origin make a billing request? The same list; a request with no Origin at all is not a browser form. */
export function originAllowed(requestOrigin: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const asked = originOf(requestOrigin);
  if (!asked) return false;
  const allowed = siteOrigins(env);
  return allowed.includes(asked) || (allowed.length === 0 && LOOPBACK.has(new URL(asked).hostname));
}
