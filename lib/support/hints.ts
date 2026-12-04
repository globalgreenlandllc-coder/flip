/**
 * "This may help right away" (2026-12-03, Contact us, "make it smart"): while a person writes, the form points to the
 * page that most often answers what they are writing about. It never stands in the way of sending: a hint is a link
 * beside the message, and the message can be sent all the same.
 *
 * By plain words, on the page, with nothing sent anywhere: the AI reading (lib/support/reading.ts) happens only after
 * a message is sent, and only for the admins.
 */
import type { Kind } from "./ticket";

export interface Hint {
  key: string;
  /** What the link does, as its words. */
  label: string;
  /** Why it may help, in a few words. */
  why: string;
  href: string;
}

const HINTS: (Hint & { words: RegExp; kinds?: Kind[] })[] = [
  { key: "cancel", words: /\b(cancel|cancell?ation|unsubscribe|stop (my|the) (plan|subscription)|end (my|the) (plan|subscription))\b/i, label: "Plan & billing", why: "Cancel or change your plan there, any time.", href: "/app/billing" },
  { key: "refund", words: /\b(refund|money back|charged twice|double charge|chargeback)\b/i, label: "Refund Policy", why: "What can be refunded, and how to ask.", href: "/refunds" },
  { key: "card", words: /\b(card|invoice|receipt|payment (failed|declined)|declined|billing (address|details))\b/i, label: "Plan & billing", why: "Your card, invoices and receipts are there.", href: "/app/billing" },
  { key: "price", words: /\b(price|pricing|how much|cost of (the )?plan|upgrade|what (do|does) .* cost)\b/i, label: "Plans & pricing", why: "What each way of analyzing costs.", href: "/app/plans" },
  { key: "limit", words: /\b(limit|allowance|no analyses left|out of analyses|used up|free analysis)\b/i, label: "Plans & pricing", why: "What your plan includes, and how to get more.", href: "/app/plans" },
  { key: "button", words: /\b(extension|browser button|bookmarklet|chrome|zillow button)\b/i, label: "Browser button", why: "How to add it to your browser.", href: "/app/extension" },
  { key: "numbers", words: /\b(loan|interest|hard money|closing costs?|holding costs?|commission|my numbers)\b/i, label: "My numbers", why: "The costs and the loan every deal is worked out with.", href: "/app/numbers" },
  { key: "method", words: /\b(arv|after[- ]repair value|comps?|how (is|are|do you) .* (calculated|worked out|estimated)|methodology|accuracy|accurate)\b/i, label: "How RenoFlip works it out", why: "Where each number comes from.", href: "/methodology" },
];

/** At most this many hints at once: a list of links is not help. */
export const HINTS_MAX = 2;

/** The hints for what has been written so far: none until there are a few words, each page once. */
export function hintsFor(message: string, kind: Kind | null): Hint[] {
  if (message.trim().length < 6) return [];
  const out: Hint[] = [];
  for (const h of HINTS) {
    if (out.length >= HINTS_MAX) break;
    if (h.kinds && (!kind || !h.kinds.includes(kind))) continue;
    if (!h.words.test(message) || out.some((o) => o.href === h.href)) continue;
    out.push({ key: h.key, label: h.label, why: h.why, href: h.href });
  }
  return out;
}
