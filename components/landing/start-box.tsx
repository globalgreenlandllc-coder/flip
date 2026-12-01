"use client";

import { useEffect } from "react";
import Link from "next/link";
import { NOTE_MS, SIGN_UP_NOTE_MS, browserNotes, noteFullAnalysis, sweepNotes } from "@/lib/finder/hand-off";

/**
 * The first screen's "Have a property in mind?" (2026-12-01, the owner's design concept: a slim field with one button).
 * A listing link, handed to the analysis (/app/analyze?link=) and started there, once (for people who come from an ad):
 * the press here is the run, as Home's box has it. This browser keeps a note of the press (lib/finder/hand-off.ts) that
 * the analysis page takes once; for someone not signed in yet it waits half an hour, while they create their account. A
 * reload, Back, a second tab, or the same address opened from anywhere else finds no note, and the form waits for its
 * button. A GET form underneath (it works without JavaScript, the link then waiting for its button): a signed-out
 * visitor is sent to sign in and arrives where they were going (lib/auth/return-to.ts). The one line under the field says
 * what the press uses (the design's, 2026-12-01: "Your first analysis is free. No card required.").
 *
 * Before, a tabbed box with a second form, ZIP codes for the deal finder. Browsing by ZIP code stays one small link
 * here (`findHref`, where the deal finder can search on this deployment: it needs real sold prices), to Find deals.
 *
 * `button`: the button's word, from the server: "Analyze free" while the press would use a free analysis, else
 * "Analyze" (never "Preview": the press starts a full analysis).
 */
export function StartBox({ signedIn, free = true, button, findHref = null }: { signedIn: boolean; free?: boolean; button: string; findHref?: string | null }) {
  // A note whose time is up is removed when this page opens (lib/finder/hand-off.ts sweepNotes): the Privacy Policy says so.
  useEffect(() => sweepNotes(browserNotes(), Date.now()), []);
  /** The press is the run: the note that starts it on the analysis page, then the page (a whole load: signing in may come first). */
  function startHouse(e: React.FormEvent<HTMLFormElement>) {
    const link = String(new FormData(e.currentTarget).get("link") ?? "").trim();
    if (!link || link.length > 2_000 || !/^https?:\/\/\S+$/i.test(link)) return;
    e.preventDefault();
    noteFullAnalysis(browserNotes(), link, Date.now(), signedIn ? NOTE_MS : SIGN_UP_NOTE_MS);
    const analysis = `/app/analyze?link=${encodeURIComponent(link)}`;
    // Someone new goes to the sign-up form, not "Welcome back": the account comes first, then the analysis.
    window.location.assign(signedIn ? analysis : `/sign-up?redirect_url=${encodeURIComponent(analysis)}`);
  }
  return (
    <div className="mt-8 max-w-[470px] text-left" data-start-box>
      <form action="/app/analyze" method="get" onSubmit={startHouse} data-hero-link>
        <label htmlFor="hero-link" className="block text-[12px] text-[#c9cec6]">
          Have a property in mind?
        </label>
        <div className="mt-2.5 flex min-w-0 items-center gap-2 rounded-[12px] border border-[#3a443b] bg-[#161c17] p-1.5 pl-3.5 focus-within:border-[#ff8055]">
          <input id="hero-link" name="link" type="url" required inputMode="url" placeholder="Paste a property listing link" className="min-w-0 flex-1 bg-transparent py-2 text-[15px] text-[#f3f3ed] outline-none placeholder:text-[#8d958c]" />
          <button type="submit" className="flex min-h-10 shrink-0 items-center gap-2 rounded-[9px] bg-[#26332a] px-4 text-sm font-semibold text-[#f3f3ed] hover:bg-[#30402f]" data-hero-start>
            {button}
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </button>
        </div>
        {/* One short line (the design's), and on the right the other way in: homes by ZIP code where the deal finder
            can search, the photos where it cannot. */}
        <div className="mt-2.5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <p className="max-w-[300px] text-[11px] leading-relaxed text-[#a6ada6]" data-hero-link-note>
            {signedIn ? "It opens the analysis of this listing and starts it, once: it uses one full analysis." : free ? "Your first analysis is free. No card required." : "Create your account, and the analysis starts by itself."}
          </p>
          {findHref ? (
            <Link href={findHref} className="shrink-0 border-b border-[#6b766b] pb-0.5 text-[11px] font-medium text-[#e5e7e0] hover:border-white hover:text-white" data-hero-browse-zip>
              Browse homes by ZIP code
            </Link>
          ) : (
            <Link href="/app/analyze" className="shrink-0 border-b border-[#6b766b] pb-0.5 text-[11px] font-medium text-[#e5e7e0] hover:border-white hover:text-white" data-hero-photos>
              No link? Use the photos
            </Link>
          )}
        </div>
      </form>
    </div>
  );
}
