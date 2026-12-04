/**
 * What goes with a message from Contact us (2026-12-03, "make it smart"): enough for the admin to see what happened
 * without writing back to ask. Two halves:
 *
 *  - what the person's browser says (the page they were on, their screen, and what the app saw go wrong shortly
 *    before: components/support/trouble-watch.tsx). It comes from the browser, so it is read as a stranger's: only the
 *    shapes below are kept, cut to size. The form lists it to the person before they send, and they may leave it off.
 *  - what the server knows about the account (the plan, the device and browser, the runs that did not finish).
 *
 * Nothing here is a house's address, a listing's link or what was typed in a form: a page is kept as its path alone
 * (no query string), and a failed request as its path and the answer's number.
 */
import type { UrgencySigns } from "./ticket";

/** One thing the app saw go wrong in this browser. */
export interface Trouble {
  /** When, in milliseconds since 1970 (the browser's clock). */
  at: number;
  /** "request": a call to RenoFlip's own server answered with an error; "error": a script error; "crash": a page fell over. */
  what: "request" | "error" | "crash";
  /** The request's path, or the page the error was on. No query string. */
  path: string | null;
  /** The answer's number, for a request (0: no answer came). */
  status: number | null;
  /** The error's own short words, for an error or a crash. */
  text: string | null;
}

/** What the browser sends with a message. */
export interface ClientContext {
  /** The page the person was on before they opened Contact us. */
  page: string | null;
  /** "1440×900": the window's size. */
  screen: string | null;
  trouble: Trouble[];
}

/** One of the person's runs that did not give a result (UsageRun: "failed", "free" or left at "started"). */
export interface RunSeen {
  at: string;
  kind: string;
  status: string;
}

/** What is kept with a ticket (SupportTicket.context, as JSON). */
export interface TicketContext extends ClientContext {
  device: string | null;
  browser: string | null;
  /** "free", "plan", "admin", or null when it could not be read. */
  plan: string | null;
  /** Analyses bought and not used, when the person has any. */
  credits: number | null;
  runs: RunSeen[];
}

export const EMPTY_CLIENT: ClientContext = { page: null, screen: null, trouble: [] };

/** The most troubles kept, and how far back they may reach. */
export const TROUBLE_MAX = 10;
export const TROUBLE_KEEP_MS = 2 * 3_600_000;
const PATH_MAX = 160;
const TEXT_MAX = 200;

const plain = (s: string, max: number) =>
  s
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * An error's words made safe to keep: a web address in them is cut to where its question mark or hash begins (what
 * follows can be a listing's link or a search), and a long quoted piece (a browser quotes what it could not read) is
 * cut short.
 */
export function scrubError(text: string): string {
  return plain(text, 600)
    .replace(/((?:https?:)?\/\/?[^\s"'<>?#]+)[?#][^\s"'<>]*/g, "$1")
    .replace(/(["'`])([^"'`]{24})[^"'`]*\1/g, "$1$2…$1")
    .slice(0, TEXT_MAX);
}

/** A path of this site, without its query string or fragment; anything else is not kept. */
export function pathOnly(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return null;
  const path = plain(raw.split(/[?#]/)[0], PATH_MAX);
  return path.startsWith("/") ? path : null;
}

function readTrouble(raw: unknown, now: number): Trouble | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.what !== "request" && r.what !== "error" && r.what !== "crash") return null;
  if (typeof r.at !== "number" || !Number.isFinite(r.at)) return null;
  // The browser's clock may be a little ahead; nothing from long ago, and nothing from the future, is kept.
  if (r.at > now + 5 * 60_000 || now - r.at > TROUBLE_KEEP_MS) return null;
  const status = typeof r.status === "number" && Number.isInteger(r.status) && r.status >= 0 && r.status <= 599 ? r.status : null;
  const text = typeof r.text === "string" ? scrubError(r.text) || null : null;
  return { at: Math.round(r.at), what: r.what, path: pathOnly(r.path), status: r.what === "request" ? status : null, text: r.what === "request" ? null : text };
}

/** What the browser sent, read as a stranger's: only what has the right shape, cut to size, the newest troubles. */
export function readClientContext(input: unknown, now: Date): ClientContext {
  if (!input || typeof input !== "object" || Array.isArray(input)) return EMPTY_CLIENT;
  const sent = input as Record<string, unknown>;
  const screen = typeof sent.screen === "string" && /^\d{2,5}×\d{2,5}$/.test(sent.screen) ? sent.screen : null;
  const trouble = (Array.isArray(sent.trouble) ? sent.trouble.slice(-40) : [])
    .map((t) => readTrouble(t, now.getTime()))
    .filter((t): t is Trouble => t !== null)
    .sort((a, b) => a.at - b.at)
    .slice(-TROUBLE_MAX);
  return { page: pathOnly(sent.page), screen, trouble };
}

/** What the server adds. */
export interface AccountContext {
  device: string | null;
  browser: string | null;
  plan: string | null;
  credits: number | null;
  runs: RunSeen[];
}

export const ticketContext = (client: ClientContext, account: AccountContext): TicketContext => ({ ...client, ...account });

/** A ticket's kept context, read back: an old or damaged row gives an empty one, never an error. */
export function parseContext(json: string | null | undefined): TicketContext {
  const empty: TicketContext = { ...EMPTY_CLIENT, device: null, browser: null, plan: null, credits: null, runs: [] };
  if (!json) return empty;
  try {
    const v = JSON.parse(json) as Partial<TicketContext> | null;
    if (!v || typeof v !== "object") return empty;
    const str = (x: unknown) => (typeof x === "string" && x ? x : null);
    return {
      page: str(v.page),
      screen: str(v.screen),
      trouble: Array.isArray(v.trouble) ? v.trouble.filter((t): t is Trouble => !!t && typeof t === "object" && typeof (t as Trouble).at === "number") : [],
      device: str(v.device),
      browser: str(v.browser),
      plan: str(v.plan),
      credits: typeof v.credits === "number" ? v.credits : null,
      runs: Array.isArray(v.runs) ? v.runs.filter((r): r is RunSeen => !!r && typeof r === "object" && typeof (r as RunSeen).at === "string") : [],
    };
  } catch {
    return empty;
  }
}

/** A run counts as "did not finish" for the urgency rules when it is this recent. */
const RUN_RECENT_MS = 6 * 3_600_000;

/** What the urgency rules look at (lib/support/ticket.ts urgencyByRules). */
export function urgencySigns(context: TicketContext, now: Date): UrgencySigns {
  const broke = context.trouble.some((t) => t.what === "crash" || (t.what === "request" && t.status !== null && t.status >= 500));
  const runFailed = context.runs.some((r) => now.getTime() - new Date(r.at).getTime() < RUN_RECENT_MS);
  return { broke, runFailed, paying: context.plan === "plan" || (context.credits ?? 0) > 0 };
}

const PLAN_WORDS: Record<string, string> = { free: "Free", plan: "Monthly plan", admin: "Admin" };
export const planWords = (plan: string | null): string => (plan ? (PLAN_WORDS[plan] ?? plan) : "Not known");

const RUN_KIND: Record<string, string> = { analyze: "Full analysis", quick: "Quick numbers" };
const RUN_STATUS: Record<string, string> = { failed: "went wrong after the AI answered", free: "got no answer from the AI", started: "never finished" };

/** One trouble in words: "Request /api/v1/analyze answered 500", "Page fell over on /app/find: …". */
export function troubleWords(t: Trouble): string {
  if (t.what === "request") return `Request ${t.path ?? "(unknown)"} ${t.status ? `answered ${t.status}` : "got no answer"}`;
  const where = t.path ? ` on ${t.path}` : "";
  return `${t.what === "crash" ? "Page fell over" : "Script error"}${where}${t.text ? `: ${t.text}` : ""}`;
}

export const runWords = (r: RunSeen): string => `${RUN_KIND[r.kind] ?? r.kind} ${RUN_STATUS[r.status] ?? r.status}`;

/** How long before the message something happened: "2 min before", "1 h 5 min before", "just before". */
export function before(at: number, written: Date): string {
  const min = Math.floor((written.getTime() - at) / 60_000);
  if (min < 1) return "just before";
  if (min < 60) return `${min} min before`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min before` : `${h} h before`;
}

/** The whole context as plain lines, for the AI reading and for a copy an admin pastes somewhere. */
export function contextLines(context: TicketContext, written: Date): string[] {
  const lines = [`Plan: ${planWords(context.plan)}${context.credits ? `, ${context.credits} single ${context.credits === 1 ? "analysis" : "analyses"} left` : ""}`];
  if (context.page) lines.push(`Page before writing: ${context.page}`);
  const on = [context.device, context.browser, context.screen].filter(Boolean).join(", ");
  if (on) lines.push(`On: ${on}`);
  for (const t of context.trouble) lines.push(`${troubleWords(t)} (${before(t.at, written)})`);
  for (const r of context.runs) lines.push(`${runWords(r)} (${before(new Date(r.at).getTime(), written)})`);
  return lines;
}
