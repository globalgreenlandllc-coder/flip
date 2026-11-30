/**
 * RenoFlip's policy pages (2026-11-30, the owner: "prepair polycy that needed for this app and place it", then
 * "pryvice policy as well"): the Terms of Service, the Privacy Policy and the Refund Policy, at /terms, /privacy and
 * /refunds. What every page shares lives here: their addresses, the day they were last changed, and the two things the
 * owner sets in Vercel rather than in this public code:
 *
 *   FLIP_CONTACT_EMAIL  the address for questions, refunds and privacy requests. The owner's answer (2026-11-30):
 *                       "still working on domain email will add later". Until it is set the pages say the address is
 *                       being set up and will appear on the page; no address is guessed and none is written here.
 *   FLIP_LEGAL_NAME     the business behind RenoFlip, once there is one. The owner's answer: "Just 'RenoFlip' for
 *                       now". When it is set, each page says "RenoFlip is operated by <name>".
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

/** How long after buying an unused single analysis credit is refunded on request (the owner's "Standard" refund rules, 2026-11-30). */
export const CREDIT_REFUND_DAYS = 14;

/** The day the three pages were last changed, as each page says it at its top. */
export const LEGAL_UPDATED = "November 30, 2026";

/** A plain email address: one @, a dot in the domain, no spaces or angle brackets, at most 254 characters. */
const EMAIL = /^[^\s@<>"'(),;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** The contact address the owner set (FLIP_CONTACT_EMAIL), or null while there is none (or it is not an address). */
export function legalContact(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.FLIP_CONTACT_EMAIL?.trim();
  if (!v || v.length > 254 || !EMAIL.test(v)) return null;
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
