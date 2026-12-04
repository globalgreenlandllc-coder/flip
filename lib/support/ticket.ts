/**
 * Contact us: the rules of a ticket (2026-12-03, the owner: "a contact us with the email, and create a ticket if
 * something does not work, and make sure it is reflected in the admin panel. Make it smart."). Nothing here touches
 * the database, the network or the page: what a message may be, how many a person may send, how urgent one is before
 * anybody has read it, and the words the pages say.
 *
 * A ticket is one message from a signed-in person and, in time, one answer from an admin. A person who has more to
 * say writes again: each message is its own ticket, and the admin page puts a person's messages side by side.
 */

/** What the person says their message is about. They choose it; the order is the form's. */
export const KINDS = ["problem", "billing", "question", "idea"] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_INFO: Record<Kind, { label: string; hint: string; ask: string }> = {
  problem: { label: "Something is not working", hint: "A page, a button or a result that went wrong.", ask: "What were you doing, and what happened instead?" },
  billing: { label: "Billing or payment", hint: "A charge, your plan, a refund.", ask: "What is it about your plan or a payment?" },
  question: { label: "A question", hint: "How something works, or what a number means.", ask: "What would you like to know?" },
  idea: { label: "An idea", hint: "Something RenoFlip should do, or do better.", ask: "What should RenoFlip do?" },
};

export const STATUSES = ["new", "open", "done"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { new: "New", open: "In progress", done: "Done" };
/** What the person who wrote it is told: they never see the admins' own words for it. */
export const STATUS_FOR_PERSON: Record<Status, string> = { new: "Received", open: "We are looking at it", done: "Closed" };

export const URGENCIES = ["high", "normal", "low"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const URGENCY_LABEL: Record<Urgency, string> = { high: "Urgent", normal: "Normal", low: "Can wait" };

export const isKind = (v: unknown): v is Kind => typeof v === "string" && (KINDS as readonly string[]).includes(v);
export const isStatus = (v: unknown): v is Status => typeof v === "string" && (STATUSES as readonly string[]).includes(v);
export const isUrgency = (v: unknown): v is Urgency => typeof v === "string" && (URGENCIES as readonly string[]).includes(v);

/** A message says something: at least this many characters once the spaces round it are gone. */
export const MESSAGE_MIN = 10;
/** And is a message, not a document. */
export const MESSAGE_MAX = 4_000;
/** An admin's answer and note. */
export const ANSWER_MAX = 6_000;
export const NOTE_MAX = 2_000;

/**
 * Half of a character that takes two units (an emoji cut in the middle, a pasted fragment) made a whole "unknown
 * character": text with such a half in it cannot be put in a link or kept as it is.
 */
export const wellFormed = (s: string): string => Array.from(s, (c) => (c.length === 1 && c >= "\uD800" && c <= "\uDFFF" ? "\uFFFD" : c)).join("");

/** Line ends made one kind, other control characters out, no more than two empty lines running, the ends trimmed. */
export function tidyText(raw: string): string {
  return wellFormed(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

export type ReadMessage = { ok: true; kind: Kind; message: string } | { ok: false; field: "kind" | "message"; error: string };

/** What the form sent, checked: the first thing wrong, in words, with the field it belongs to. */
export function readMessage(input: unknown): ReadMessage {
  const sent = input && typeof input === "object" && !Array.isArray(input) ? (input as { kind?: unknown; message?: unknown }) : {};
  if (!isKind(sent.kind)) return { ok: false, field: "kind", error: "Choose what your message is about." };
  if (typeof sent.message !== "string") return { ok: false, field: "message", error: "Write your message." };
  const message = tidyText(sent.message);
  if (message.length === 0) return { ok: false, field: "message", error: "Write your message." };
  if (message.length < MESSAGE_MIN) return { ok: false, field: "message", error: "Say a little more, so we can help: a sentence is enough." };
  if (message.length > MESSAGE_MAX) return { ok: false, field: "message", error: `That is too long to send in one message (${message.length.toLocaleString("en-US")} characters; the most is ${MESSAGE_MAX.toLocaleString("en-US")}). Shorten it, or send the rest in a second message.` };
  return { ok: true, kind: sent.kind, message };
}

/** How many messages one person may send: enough for anyone with a real problem, too few to flood the admins. */
export const LIMITS = { hour: 5, day: 15 } as const;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Why this person cannot send another message just now (given when their last day's were sent), or null. */
export function limitProblem(sentAt: readonly Date[], now: Date): string | null {
  const t = now.getTime();
  const lastDay = sentAt.filter((d) => t - d.getTime() < DAY_MS);
  if (lastDay.length >= LIMITS.day) return "You have sent many messages today, and we have them all. Write again tomorrow, or email us.";
  if (lastDay.filter((d) => t - d.getTime() < HOUR_MS).length >= LIMITS.hour) return "You have sent several messages in the last hour, and we have them all. Write again in a little while, or email us.";
  return null;
}

/** A second press of Send, or the page sent twice: the same words from the same person within these minutes are one ticket. */
export const SAME_WITHIN_MS = 10 * 60_000;
export function sameAsLast(last: { kind: string; message: string; createdAt: Date } | null | undefined, kind: Kind, message: string, now: Date): boolean {
  return !!last && last.kind === kind && last.message === message && now.getTime() - last.createdAt.getTime() < SAME_WITHIN_MS;
}

/** What the rules look at to say how urgent a message is (lib/support/context.ts fills it in). */
export interface UrgencySigns {
  /** A page of the app fell over, or the app's own server failed (a 5xx), shortly before the message. */
  broke: boolean;
  /** One of the person's analyses did not finish in the last hours. */
  runFailed: boolean;
  /** The person pays: a plan, or analyses bought. */
  paying: boolean;
}

/**
 * How urgent a message is before anybody has read it. Money first: every billing message is urgent. A problem is
 * urgent when the app itself saw something break, or when it is a paying person's. An idea can wait. The AI reading
 * (lib/support/reading.ts) may raise this, never lower it: a rule that said "urgent" had a reason.
 */
export function urgencyByRules(kind: Kind, signs: UrgencySigns): Urgency {
  if (kind === "billing") return "high";
  if (kind === "problem") return signs.broke || signs.runFailed || signs.paying ? "high" : "normal";
  if (kind === "idea") return "low";
  return "normal";
}

const RANK: Record<Urgency, number> = { high: 0, normal: 1, low: 2 };
/** The more urgent of two. */
export const moreUrgent = (a: Urgency, b: Urgency): Urgency => (RANK[a] <= RANK[b] ? a : b);

/** Waiting for an admin. */
export const needsYou = (status: string): boolean => status === "new" || status === "open";

/** How the admin list is ordered: what needs an admin first, the urgent ones above the rest, then the oldest waiting. */
export function byNeed<T extends { status: string; urgency: string; createdAt: Date }>(rows: readonly T[]): T[] {
  const rank = (r: T) => (isUrgency(r.urgency) ? RANK[r.urgency] : 1);
  return [...rows].sort((a, b) => {
    const waiting = Number(needsYou(b.status)) - Number(needsYou(a.status));
    if (waiting) return waiting;
    // Among the ones done, the newest first: that is the one just closed.
    if (!needsYou(a.status)) return b.createdAt.getTime() - a.createdAt.getTime();
    return rank(a) - rank(b) || a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** "#42": how a ticket is named to the person and to the admin, and in the subject of the email that answers it. */
export const ticketNumber = (id: number): string => `#${id}`;

/** A message's first words, for a list: one line, cut at a word. */
export function firstWords(message: string, max = 90): string {
  const line = message.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[.,;:!?-]+$/, "")}…`;
}

/** The most of a link's address a mail app is sure to take; past it the quoted message is cut, never the answer. */
const MAILTO_MAX = 1_800;

/**
 * The link that opens the admin's own mail app with the answer written: to the person, "RenoFlip support #42" as the
 * subject, the answer, and under it what they wrote (cut if the link would grow too long for a mail app). RenoFlip
 * sends no email itself: the admin presses Send in their own mail.
 */
export function answerMailto(o: { to: string; id: number; answer: string; message: string }): string {
  const subject = `RenoFlip support ${ticketNumber(o.id)}`;
  const head = `mailto:${encodeURIComponent(wellFormed(o.to)).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=`;
  const answer = encodeURIComponent(`${wellFormed(o.answer).trim()}\n\n`);
  const quoteOf = (text: string) => encodeURIComponent(`You wrote:\n${text.split("\n").map((l) => `> ${l}`).join("\n")}\n`);
  // Cut by whole characters (an emoji is two units: half of one cannot be put in a link).
  const chars = Array.from(wellFormed(o.message));
  let keep = chars.length;
  let quote = quoteOf(chars.join(""));
  while (keep > 0 && head.length + answer.length + quote.length > MAILTO_MAX) {
    keep = Math.max(0, keep - 40);
    quote = keep ? quoteOf(`${chars.slice(0, keep).join("").trimEnd()}…`) : "";
  }
  return head + answer + quote;
}
