"use client";

/**
 * A workspace page that fell over (2026-12-03, with Contact us: "create a ticket if something does not work"). In
 * place of the framework's bare error screen: what happened in plain words, Try again, and Report this problem, which
 * opens Contact us on "Something is not working" with this error already noted for the message to carry
 * (components/support/trouble-watch.tsx noteCrash: the error's first line and the page, in this tab only, sent only if
 * the person sends a message). The sidebar and the top bar stay: only the page's own part is replaced.
 */
import Link from "next/link";
import { useEffect } from "react";
import { Icon } from "@/components/ui/icon";
import { noteCrash } from "@/components/support/trouble-watch";

export default function WorkspaceError({ error, retry }: { error: Error & { digest?: string }; /** Asks the server for the page again (Next 16.3: `reset` would only redraw what failed). */ retry: () => void }) {
  useEffect(() => {
    // In production the server keeps an error's words to itself and gives the browser a reference (digest): that is
    // what lets us find it in the logs, so it comes first (the note keeps only so many characters).
    noteCrash(error.digest ? `Server error (reference ${error.digest})` : error.message || "Unknown error", window.location.pathname);
  }, [error]);

  return (
    <div className="max-w-xl" data-app-error>
      <div className="card flex flex-col gap-5 p-6 sm:p-7">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bad-soft text-bad">
            <Icon name="alert" className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-[-0.03em] text-ink-950">This page did not load.</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-700">Something went wrong on our side. Your deals and your numbers are safe. Try again; if it happens again, tell us and we will look at it.</p>
            {error.digest && (
              <p className="tabular mt-2 text-xs text-ink-500" data-app-error-ref>
                Reference: {error.digest}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={() => retry()} data-app-error-retry>
            <Icon name="refresh" className="h-4 w-4" />
            Try again
          </button>
          <Link href="/app/contact?about=problem" className="btn-secondary" data-app-error-report>
            <Icon name="mail" className="h-4 w-4" />
            Report this problem
          </Link>
        </div>
      </div>
    </div>
  );
}
