"use client";

/**
 * "Continue with Google" leaves the page. Two ways it can leave a form looking busy with nothing going on, and the
 * way out of both (the independent review of 2026-12-03):
 *
 *  - the sign-in service answered "on the way to Google" and the browser never left (a redirect a browser add-on
 *    stopped, say): `watch()` starts a wait, after which the form is told the page is still here ("never-left");
 *  - the person came back from Google's page with the browser's Back button, and the browser put this page back
 *    exactly as it was, spinner and every button off (its back-forward cache): the form is told that too ("came-back").
 */
import { useEffect, useRef } from "react";

/** How long after "on the way to Google" the page may still be here before the form says Google did not open. */
const GOOGLE_OPENS_WITHIN_MS = 10_000;

export function useGoogleWatch(release: (why: "came-back" | "never-left") => void): () => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(release);
  useEffect(() => {
    latest.current = release;
  });
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      if (timer.current) clearTimeout(timer.current);
      latest.current("came-back");
    };
    window.addEventListener("pageshow", shown);
    return () => {
      window.removeEventListener("pageshow", shown);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current("never-left"), GOOGLE_OPENS_WITHIN_MS);
  };
}

/** What a form says when Google did not open. */
export const GOOGLE_DID_NOT_OPEN = "Google did not open. Try again, or use your email address.";
