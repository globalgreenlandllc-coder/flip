/**
 * Who listed a home (2026-12-01, the owner's "Agent's name + phone": call about an offer right away): the listing
 * agent and office as RentCast gives them (`listingAgent`, `listingOffice`), their name, phone and email, each kept only
 * where it reads as one. Shown on a Find deals home, its map card, and its full analysis (carried there sealed, with
 * its market: lib/listing/listing-market.ts). Their websites are not kept: nothing shows them.
 *
 * Held to (the review of 2026-12-01):
 *   - text cut by whole characters, never half of one; invisible and direction-changing characters (bidi marks,
 *     embeddings and isolates, zero-width ones) taken out, so a name cannot turn a phone number around beside it;
 *   - a value longer than any real one is no value: never cut into another (an email cut at its domain is another
 *     address);
 *   - an email of the plain characters an address has: none of a mailto link's own (`?`, `&`, `%`, `#`), so a listing
 *     cannot add a hidden copy or a written message to the email a person sends;
 *   - a phone of digits and the usual marks (7 to 15 digits), with its extension where it gives one ("x123", "ext. 5").
 *
 * Pure; bundled for the browser too.
 */

export interface ListingContact {
  name: string | null;
  phone: string | null;
  email: string | null;
}

/** Control characters, and the invisible ones that change how text around them reads. */
const HIDDEN = /[\u0000-\u001f\u007f؜​-‏‪-‮⁠-⁩﻿]/g;
/** Half a character (a lone surrogate). */
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** A value as text: no hidden characters, no half one, spaces as one; null when empty or longer than `most` characters. */
function textOf(v: unknown, most: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(HALF, "").replace(HIDDEN, " ").replace(/\s+/g, " ").trim();
  return s && Array.from(s).length <= most ? s : null;
}
/** A name: as textOf, but a long one cut to `most` whole characters rather than dropped. */
function nameOf(v: unknown, most: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(HALF, "").replace(HIDDEN, " ").replace(/\s+/g, " ").trim();
  const cut = Array.from(s).slice(0, most).join("").trim();
  return cut || null;
}

const PHONE = /^(\+?[\d ().-]{7,30}?)(?:\s*,?\s*(?:x|ext\.?|extension)\s*(\d{1,6}))?$/i;
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

/** A phone's number and its extension, where it reads as a phone. */
export function phoneParts(phone: string): { number: string; ext: string | null } | null {
  const m = PHONE.exec(phone.trim());
  if (!m) return null;
  const digits = m[1].replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15 ? { number: m[1].trim(), ext: m[2] ?? null } : null;
}

export function cleanContact(raw: unknown): ListingContact | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = nameOf(r.name, 100);
  const phoneSaid = textOf(r.phone, 40);
  const phone = phoneSaid && phoneParts(phoneSaid) ? phoneSaid : null;
  const emailSaid = textOf(r.email, 254);
  const email = emailSaid && EMAIL.test(emailSaid) ? emailSaid : null;
  return name || phone || email ? { name, phone, email } : null;
}

/**
 * A number as people write it: a US one "(425) 555-0100" or "+1 (425) 555-0100", seven digits "555-0100"; one from
 * elsewhere ("+49 30 123456") as given; its extension after it ("ext. 123").
 */
export function phoneWords(phone: string): string {
  const p = phoneParts(phone);
  if (!p) return phone;
  const d = p.number.replace(/\D/g, "");
  const plus = p.number.startsWith("+");
  const us = !plus || d.startsWith("1");
  const main =
    us && d.length === 11 && d.startsWith("1")
      ? `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`
      : us && !plus && d.length === 10
        ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
        : us && !plus && d.length === 7
          ? `${d.slice(0, 3)}-${d.slice(3)}`
          : p.number;
  return p.ext ? `${main} ext. ${p.ext}` : main;
}

/** The number as a link a phone dials: +1 for a US number of 10 digits, + where it was given, its extension after. */
export function telHref(phone: string): string {
  const p = phoneParts(phone);
  const d = (p?.number ?? phone).replace(/\D/g, "");
  const plus = (p?.number ?? phone).trim().startsWith("+");
  const dial = plus || (d.length === 11 && d.startsWith("1")) ? `+${d}` : d.length === 10 ? `+1${d}` : d;
  return `tel:${dial}${p?.ext ? `;ext=${p.ext}` : ""}`;
}

/** Who to call about it: whose name, and each phone and email with whose it is (the agent's first, else the office's). */
export interface ListedBy {
  who: string;
  phone: { number: string; of: "agent" | "office" } | null;
  email: { address: string; of: "agent" | "office" } | null;
  /** True where the agent is named: an office's phone or email is then said to be the office's. */
  agentNamed: boolean;
}

export function listedBy(agent: ListingContact | null | undefined, office: ListingContact | null | undefined): ListedBy | null {
  const a = agent?.name ?? null;
  const o = office?.name ?? null;
  const same = !!a && !!o && a.toLowerCase() === o.toLowerCase();
  const phone = agent?.phone ? { number: agent.phone, of: "agent" as const } : office?.phone ? { number: office.phone, of: "office" as const } : null;
  const email = agent?.email ? { address: agent.email, of: "agent" as const } : office?.email ? { address: office.email, of: "office" as const } : null;
  if (!a && !o && !phone && !email) return null;
  const who = a && o && !same ? `${a} (${o})` : (a ?? o ?? (agent ? "the listing agent" : "the listing office"));
  return { who, phone, email, agentNamed: !!a };
}
