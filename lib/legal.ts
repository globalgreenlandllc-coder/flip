/**
 * RenoFlip's policy pages (2026-11-30, the owner: "prepair polycy that needed for this app and place it", then
 * "pryvice policy as well"): the Terms of Service, the Privacy Policy and the Refund Policy, at /terms, /privacy and
 * /refunds. What every page shares lives here: their addresses, the day they were last changed, where to write, and who
 * runs RenoFlip:
 *
 *   the contact address  RenoFlip's public business address, info@renoflip.app (the owner, 2026-11-30, once the
 *                        domain's email existed): every page shows it, as a mailto link. FLIP_CONTACT_EMAIL (optional,
 *                        Vercel), when it is a plain address, takes its place.
 *   FLIP_LEGAL_NAME      the business behind RenoFlip, once there is one. The owner's answer: "Just 'RenoFlip' for
 *                        now". When it is set, each page says "RenoFlip is operated by <name>".
 *
 * Pure: reads only the settings it is given.
 */

export const LEGAL = { terms: "/terms", privacy: "/privacy", refunds: "/refunds" } as const;
export type LegalPage = keyof typeof LEGAL;

export const LEGAL_TITLES: Record<LegalPage, string> = {
  terms: "Terms of Service",
  privacy: "Privacy Policy",
  refunds: "Refund Policy",
};

/** How long after buying an unused single listing analysis is refunded on request (the owner's "Standard" refund rules, 2026-11-30). */
export const CREDIT_REFUND_DAYS = 14;

/** The day the three pages were first published. */
export const LEGAL_UPDATED = "November 30, 2026";

/**
 * The day each page was last changed, as it says at its top. All three on 2026-12-01: the owner's pricing (the first
 * full analysis free once, a single listing analysis, the monthly plan per billing cycle), and in the Privacy Policy
 * also where an account first came from is kept with it (lib/visits/signup-source.ts). The Privacy Policy again on
 * 2026-12-03: the Meta Pixel (components/meta-pixel.tsx), and Contact us (what goes with a message, and that the AI
 * service reads it for us: lib/support). And on 2026-12-04: the people who run RenoFlip see each payment as Stripe has
 * it (Admin → Users & money). And on 2026-12-05: a run that gave no result keeps why, as a short code.
 */
export const LEGAL_UPDATED_ON: Record<LegalPage, string> = { terms: "December 1, 2026", privacy: "December 5, 2026", refunds: "December 1, 2026" };

/** A plain email address: one @, a dot in the domain, no spaces or angle brackets, at most 254 characters. */
const EMAIL = /^[^\s@<>"'(),;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** RenoFlip's public business contact address, the one the policy pages give unless FLIP_CONTACT_EMAIL says another. */
export const CONTACT_EMAIL = "info@renoflip.app";

/** Where to write: FLIP_CONTACT_EMAIL when it is a plain address, otherwise RenoFlip's own (CONTACT_EMAIL). */
export function legalContact(env: Record<string, string | undefined> = process.env): string {
  const v = env.FLIP_CONTACT_EMAIL?.trim();
  if (!v || v.length > 254 || !EMAIL.test(v)) return CONTACT_EMAIL;
  return v;
}

/**
 * The business behind RenoFlip (FLIP_LEGAL_NAME), or null while there is none: letters, digits, spaces and the
 * punctuation a company's name uses, at most 120 characters. Anything else is not shown.
 */
export function legalName(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.FLIP_LEGAL_NAME?.trim();
  // A line break or other control character is not part of a name.
  if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  const v = raw.replace(/ +/g, " ");
  if (v.length > 120 || !/^[\p{L}\p{N} .,&'’()\-]+$/u.test(v) || !/[\p{L}\p{N}]/u.test(v)) return null;
  return v;
}
