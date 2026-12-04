/**
 * What the app saw go wrong in this browser, kept for a little while so that a message from Contact us can carry it
 * (2026-12-03, "create a ticket if something does not work … make it smart"): the person says "it did not work", and
 * the ticket already says which request failed and how. The rules only; the watching is in
 * components/support/trouble-watch.tsx.
 *
 * It stays in this tab (sessionStorage), is sent nowhere until the person sends a message with it, and the form shows
 * it to them first. A request is its path and the answer's number (no query string, nothing that was sent or came
 * back); an error is its first line, with any web address in it cut at its question mark and a long quote cut short
 * (lib/support/context.ts scrubError).
 */
import { TROUBLE_KEEP_MS, TROUBLE_MAX, pathOnly, scrubError, type Trouble } from "./context";

/** Where it is kept, in the tab. */
export const TROUBLE_KEY = "rf-trouble";
/** The page the person was on before Contact us, kept the same way. */
export const LAST_PAGE_KEY = "rf-last-page";

/** Add one, dropping what is too old, an exact repeat within a few seconds, and all but the newest few. */
export function addTrouble(list: readonly Trouble[], one: Trouble, now: number): Trouble[] {
  const fresh = list.filter((t) => now - t.at < TROUBLE_KEEP_MS);
  const last = fresh[fresh.length - 1];
  // The same thing again at once (a retry loop, an error thrown on every frame) is one thing.
  if (last && last.what === one.what && last.path === one.path && last.status === one.status && last.text === one.text && one.at - last.at < 5_000) return fresh;
  return [...fresh, one].slice(-TROUBLE_MAX);
}

/**
 * A request that was answered, by its address and the answer's number: a trouble when it is one of RenoFlip's own API
 * calls answered with an error. A 401 is being signed out, which the app says by itself; a picture that is not there
 * (404 under /pictures) is not a fault either.
 */
export function troubleFromRequest(entry: { name: string; responseStatus?: number }, origin: string, now: number): Trouble | null {
  let url: URL;
  try {
    url = new URL(entry.name, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || !url.pathname.startsWith("/api/")) return null;
  const status = entry.responseStatus;
  if (typeof status !== "number" || status < 400 || status === 401) return null;
  if (status === 404 && url.pathname.startsWith("/api/v1/pictures")) return null;
  // The message being sent is not a trouble of its own.
  if (url.pathname.startsWith("/api/v1/support")) return null;
  return { at: now, what: "request", path: pathOnly(url.pathname), status, text: null };
}

/**
 * A call to RenoFlip's own API that got no answer at all (the connection failed, the server was not reached). A
 * request the page itself gave up (the person moved on) is not a trouble.
 */
export function troubleFromNoAnswer(address: string, origin: string, error: unknown, now: number): Trouble | null {
  if ((error as { name?: unknown } | null)?.name === "AbortError") return null;
  let url: URL;
  try {
    url = new URL(address, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || !url.pathname.startsWith("/api/") || url.pathname.startsWith("/api/v1/support")) return null;
  return { at: now, what: "request", path: pathOnly(url.pathname), status: 0, text: null };
}

/** A script error or a page that fell over, as its first line. */
export function troubleFromError(what: "error" | "crash", message: unknown, page: string, now: number): Trouble | null {
  const text = typeof message === "string" ? scrubError(message.split("\n")[0]) : "";
  // A browser's "Script error." says nothing; a request dropped because the person moved on is not a fault; and the
  // framework's own way of changing page (it throws to do it) is not one either.
  if (what === "error" && (!text || /^Script error\.?$/i.test(text) || /ResizeObserver loop|abort|NEXT_REDIRECT|NEXT_NOT_FOUND/i.test(text))) return null;
  return { at: now, what, path: pathOnly(page), status: null, text: text || null };
}

/** The kept list, read back: anything that is not a list of troubles is none. */
export function parseTrouble(json: string | null, now: number): Trouble[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v.filter((t): t is Trouble => !!t && typeof t === "object" && typeof (t as Trouble).at === "number" && now - (t as Trouble).at < TROUBLE_KEEP_MS && ["request", "error", "crash"].includes((t as Trouble).what)).slice(-TROUBLE_MAX);
  } catch {
    return [];
  }
}

/** Contact us is not "the page the person was on". */
export const isContactPage = (pathname: string): boolean => pathname === "/app/contact" || pathname.startsWith("/app/contact/");
