"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { NOTE_MS, SIGN_UP_NOTE_MS, browserNotes, noteFullAnalysis, sweepNotes } from "@/lib/finder/hand-off";

/**
 * The hero's two ways in, as real ways in. "Check one house": a listing link, handed to the analysis (/app/analyze?link=)
 * and started there, once (2026-12-01, for people who come from an ad): the press here is the run, as Home's box has
 * it. This browser keeps a note of the press (lib/finder/hand-off.ts) that the analysis page takes once; for someone
 * not signed in yet it waits half an hour, while they create their account. A reload, Back, a second tab, or the
 * same address opened from anywhere else finds no note, and the form waits for its button. "Find deals by ZIP code":
 * zip codes, handed to the deal finder filled in (/app/find?zips=); nothing is searched until the search is run there,
 * and the finder says what a search will use first. Both are GET forms underneath (they work without JavaScript, the
 * link then waiting for its button): a signed-out visitor is sent to sign in and arrives where they were going
 * (lib/auth/return-to.ts).
 *
 * `finder`: whether the deal finder can search on this deployment (it needs real sold prices). Without it the box is
 * the link form alone.
 */
type Way = "house" | "area";

/** One to five five-digit zip codes, with spaces, commas or semicolons between them (the finder's own rule). */
const ZIPS_PATTERN = "\\s*\\d{5}(?:[\\s,;]+\\d{5}){0,4}[\\s,;]*";

/** `free`: a new account's first full analysis is free (the plan settings in force, lib/plans): the button may say so. */
export function StartBox({ signedIn, finder, free = true }: { signedIn: boolean; finder: boolean; free?: boolean }) {
  const [way, setWay] = useState<Way>("house");
  const id = useId();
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
  /** `short`: the label where the two tabs share little room: a narrow phone, and a small laptop (the box stands beside the picture there). */
  const tab = (w: Way, label: string, short: string, icon: "link" | "map") => (
    <button
      type="button"
      role="tab"
      id={`${id}-tab-${w}`}
      aria-selected={way === w}
      aria-controls={`${id}-panel-${w}`}
      tabIndex={way === w ? 0 : -1}
      onClick={() => setWay(w)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const next: Way = w === "house" ? "area" : "house";
        setWay(next);
        document.getElementById(`${id}-tab-${next}`)?.focus();
      }}
      aria-label={label}
      className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-[8px] px-2 py-2 text-sm font-bold motion-safe:transition-colors sm:px-3 ${way === w ? "bg-[#141820] text-white" : "text-[#3d4452] hover:bg-[#eef0f4]"}`}
      data-start-tab={w}
    >
      <Icon name={icon} className="h-4 w-4 shrink-0" />
      <span className="hidden truncate min-[430px]:inline lg:hidden xl:inline">{label}</span>
      <span className="truncate min-[430px]:hidden lg:inline xl:hidden">{short}</span>
    </button>
  );
  return (
    <div className="relative z-[1] mx-auto mt-9 max-w-[720px] rounded-[16px] border border-[#d5dae1] bg-white p-3 text-left shadow-[0_18px_50px_-28px_rgb(20_24_32_/_0.35)] sm:p-4" data-start-box>
      {finder && (
        <div role="tablist" aria-label="Two ways to start" className="mb-3 flex gap-1.5 rounded-[11px] bg-[#f3f4f7] p-1">
          {tab("house", "Check one house", "One house", "link")}
          {tab("area", "Find deals by ZIP code", "Deals by ZIP", "map")}
        </div>
      )}

      <div hidden={way !== "house"} role={finder ? "tabpanel" : undefined} id={`${id}-panel-house`} aria-labelledby={finder ? `${id}-tab-house` : undefined}>
        <form action="/app/analyze" method="get" onSubmit={startHouse} data-hero-link>
          <label htmlFor="hero-link" className="block px-1 text-sm font-semibold text-[#2a303b]">
            Paste the listing&apos;s link
          </label>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
            <input id="hero-link" name="link" type="url" required inputMode="url" placeholder="A Zillow, Redfin or Realtor.com link" className="min-w-0 rounded-[9px] border border-[#d5dae1] bg-white px-3.5 py-3 text-[15px] text-[#141820] outline-none placeholder:text-[#626a77] focus:border-[#141820]" />
            <button type="submit" className="btn-accent" data-hero-start>
              {signedIn || !free ? "Analyze this listing" : "Analyze one listing free"}
            </button>
          </div>
          <p className="mt-2.5 px-1 text-xs leading-relaxed text-[#626a77]" data-hero-link-note>
            {signedIn ? "It opens the analysis of this listing and starts it, once: it uses one full analysis." : "Create your free account and the analysis of this listing starts by itself, once. No credit card required."}{" "}
            <Link href="/app/analyze" className="font-semibold text-[#2a303b] underline underline-offset-2 hover:text-[#141820]">
              No link? Use the photos and the asking price.
            </Link>
          </p>
        </form>
      </div>

      {finder && (
        <div hidden={way !== "area"} role="tabpanel" id={`${id}-panel-area`} aria-labelledby={`${id}-tab-area`}>
          <form action="/app/find" method="get" data-hero-zips>
            <label htmlFor="hero-zips" className="block px-1 text-sm font-semibold text-[#2a303b]">
              Where do you buy? Up to five ZIP codes
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
              {/* The ordinary keyboard: a phone's number pad has no comma or space to put between two zip codes. */}
              <input id="hero-zips" name="zips" type="text" required pattern={ZIPS_PATTERN} title="One to five 5-digit ZIP codes, like 98103, 98117" placeholder="98103, 98117" autoComplete="postal-code" className="min-w-0 rounded-[9px] border border-[#d5dae1] bg-white px-3.5 py-3 text-[15px] text-[#141820] outline-none placeholder:text-[#626a77] focus:border-[#141820]" />
              <button type="submit" className="btn-accent">
                Find deals here
              </button>
            </div>
            <p className="mt-2.5 px-1 text-xs leading-relaxed text-[#626a77]">
              {signedIn ? "It opens Find deals with your ZIP codes filled in." : "Sign in or create a free account; Find deals then opens with your ZIP codes filled in."} There you set the price range, the profit you want and how much repair to expect, and it says what a search will use before it runs.
            </p>
          </form>
        </div>
      )}
    </div>
  );
}
