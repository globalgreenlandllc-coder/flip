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
 *   past_due  a renewal failed and Stripe is still retrying it: access stays through that window. When Stripe gives up
 *             it moves the subscription to "canceled" or "unpaid" (the account's own retry settings), and access ends.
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
  eventAt: Date;
}

/** Access taken back holds for the period it happened in: a later period, paid for again, is a new one. */
export const revoked = (s: Pick<Sub, "revokedAt" | "periodStart">) => s.revokedAt !== null && s.revokedAt.getTime() >= s.periodStart.getTime();

/** Does this subscription give the plan now? */
export function subscriptionActive(s: Pick<Sub, "status" | "periodStart" | "periodEnd" | "revokedAt">, now: Date): boolean {
  return isActiveStatus(s.status) && !revoked(s) && now.getTime() < s.periodEnd.getTime() + RENEWAL_GRACE_MS;
}

/** The one that counts among a person's subscriptions: an active one, the one whose period ends last. */
export function activeSubscription<S extends Pick<Sub, "status" | "periodStart" | "periodEnd" | "revokedAt">>(subs: S[], now: Date): S | null {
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

/**
 * The addresses of this site a checkout or the billing portal may send the person back to, the main one first:
 * Vercel's own names for the deployment (the production address, this deployment's, the branch's) and whatever the
 * project lists in FLIP_BILLING_ORIGINS. Nothing a request says about itself is ever added to this list.
 */
export function siteOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const named = [env.VERCEL_PROJECT_PRODUCTION_URL, ...(env.FLIP_BILLING_ORIGINS ?? "").split(/[\s,]+/), env.VERCEL_BRANCH_URL, env.VERCEL_URL].map(originOf).filter((o): o is string => o !== null);
  // Only https, except this machine itself.
  return [...new Set(named.filter((o) => o.startsWith("https://") || LOOPBACK.has(new URL(o).hostname)))];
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
