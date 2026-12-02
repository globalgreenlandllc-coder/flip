"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/icon";

const KEY = "renoflip:numbers-nudge";

// Whether the offer was skipped: a note in this browser, or (where the browser keeps none) for this visit only.
let skippedThisVisit = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const wasSkipped = () => {
  if (skippedThisVisit) return true;
  try {
    return window.localStorage.getItem(KEY) === "skip";
  } catch {
    return false;
  }
};
function skip() {
  skippedThisVisit = true;
  try {
    window.localStorage.setItem(KEY, "skip");
  } catch {
    // Without storage it is skipped for this visit only.
  }
  for (const fn of listeners) fn();
}

/**
 * Offered once, before a person's first analyses: "set your numbers". Shown only to someone who has saved none
 * (`saved`, which the page reads on the server: the offer asks nothing of the app's API), and gone for good once they
 * skip it (a note in this browser) or save their numbers. It never stands in the way: the analysis runs on the
 * typical numbers either way.
 */
export function NumbersNudge({ saved, className = "mb-6" }: { saved: boolean; className?: string }) {
  // On the server, and until the browser has been asked, it is taken as skipped: nothing is drawn that might be taken back.
  const skipped = useSyncExternalStore(subscribe, wasSkipped, () => true);
  if (saved || skipped) return null;
  return (
    <div className={`card ${className} flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4 print:hidden`} data-numbers-nudge>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#f4f7f3] text-ink-900">
        <Icon name="sliders" className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-ink-900">Make the margin yours</p>
        <p className="text-xs leading-relaxed text-ink-500">
          RenoFlip works out every deal with typical lender, closing and holding costs until you tell it yours: your lender&apos;s rate and points, the agents, escrow, title and transfer or excise tax, your crew. It takes about two minutes.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/app/numbers" className="btn-primary text-sm" data-numbers-nudge-go>
          Set my numbers
        </Link>
        <button type="button" className="btn-secondary text-sm" onClick={skip} data-numbers-nudge-skip>
          Skip for now
        </button>
      </div>
    </div>
  );
}
