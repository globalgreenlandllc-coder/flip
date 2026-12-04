"use client";

/**
 * Notes, in this tab only, what the app saw go wrong (2026-12-03, Contact us): a call to RenoFlip's own server that
 * answered with an error or got no answer, a script error, a page that fell over. Nothing is sent anywhere from here. When the person
 * writes to us, the form shows them what was noted and sends it with their message unless they untick it
 * (components/support/contact-form.tsx). The rules, and what is never kept, are in lib/support/trouble.ts.
 *
 * It also remembers the page the person was on, so that a message can say where they came to Contact us from.
 * It draws nothing.
 */
import { useEffect, useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { LAST_PAGE_KEY, TROUBLE_KEY, addTrouble, isContactPage, parseTrouble, troubleFromError, troubleFromNoAnswer, troubleFromRequest } from "@/lib/support/trouble";
import type { Trouble } from "@/lib/support/context";

/** Said on the window when what is kept changes, so that an open form shows it (subscribeTrouble). */
const CHANGED = "rf-trouble-changed";
const saidChanged = () => window.dispatchEvent(new Event(CHANGED));

/** A browser may refuse the tab's storage (private windows, a full disk): then nothing is noted, and nothing breaks. */
function note(one: Trouble | null) {
  if (!one) return;
  try {
    const now = Date.now();
    sessionStorage.setItem(TROUBLE_KEY, JSON.stringify(addTrouble(parseTrouble(sessionStorage.getItem(TROUBLE_KEY), now), one, now)));
    saidChanged();
  } catch {
    // Nothing to do: the message is sent without it.
  }
}

/** A page that fell over (app/app/error.tsx says so here), so that "Report this problem" carries it. */
export function noteCrash(message: string, page: string) {
  note(troubleFromError("crash", message, page, Date.now()));
}

/** What was noted in this tab: the page the person was on, and what went wrong. */
export interface Kept {
  page: string | null;
  trouble: Trouble[];
}
/** Nothing kept: what the server draws (it has no tab), and a browser that refuses the tab's storage. */
export const NOTHING_KEPT = JSON.stringify({ page: null, trouble: [] } satisfies Kept);

/**
 * What the tab keeps, for the form to show and to send, read the way React reads a store outside it
 * (useSyncExternalStore): as one text, the same text while nothing changed, with what is too old already left out.
 */
export function keptSnapshot(): string {
  try {
    return JSON.stringify({ page: sessionStorage.getItem(LAST_PAGE_KEY), trouble: parseTrouble(sessionStorage.getItem(TROUBLE_KEY), Date.now()) } satisfies Kept);
  } catch {
    return NOTHING_KEPT;
  }
}
export function subscribeTrouble(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

/** Once a message has carried them, the same troubles are not sent again with the next one. */
export function forgetTrouble() {
  try {
    sessionStorage.removeItem(TROUBLE_KEY);
    saidChanged();
  } catch {
    // As above.
  }
}

export function TroubleWatch() {
  const pathname = usePathname();

  useEffect(() => {
    if (isContactPage(pathname)) return;
    try {
      sessionStorage.setItem(LAST_PAGE_KEY, pathname);
    } catch {
      // As above.
    }
  }, [pathname]);

  // A layout effect: every one of those runs before any page's own (passive) effects, so the watcher is in place
  // before a page asks the server for anything as it opens.
  useLayoutEffect(() => {
    const onError = (e: ErrorEvent) => note(troubleFromError("error", e.message, window.location.pathname, Date.now()));
    const onRejection = (e: PromiseRejectionEvent) => {
      const why: unknown = e.reason;
      note(troubleFromError("error", why instanceof Error ? why.message : typeof why === "string" ? why : "", window.location.pathname, Date.now()));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    // The page's requests pass through this on their way out and back, unchanged: the same call, the same answer or
    // the same error for whoever asked. All it does is look at the answer's address and number (never what was sent
    // or what came back) and note one of RenoFlip's own API calls that failed. (The browser's own list of finished
    // requests would do without it, but it leaves out an answer whose body nobody read, which is what a failed call's
    // often is.) Whatever goes wrong in the noting stays here: a request is never broken by being watched.
    const plain = window.fetch;
    const quietly = (get: () => Trouble | null) => {
      try {
        note(get());
      } catch {
        // Nothing noted.
      }
    };
    const watched: typeof window.fetch = async (input, init) => {
      let res: Response;
      try {
        res = await plain.call(window, input, init);
      } catch (err) {
        quietly(() => troubleFromNoAnswer(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.origin, err, Date.now()));
        throw err;
      }
      if (res.status >= 400) quietly(() => troubleFromRequest({ name: res.url || (typeof input === "string" ? input : input instanceof URL ? input.href : input.url), responseStatus: res.status }, window.location.origin, Date.now()));
      return res;
    };
    window.fetch = watched;
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      // Put back only what this put there: if something else has wrapped it since, that is left alone.
      if (window.fetch === watched) window.fetch = plain;
    };
  }, []);

  return null;
}
