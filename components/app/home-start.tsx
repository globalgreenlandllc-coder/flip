"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/icon";
import { browserNotes, noteFullAnalysis } from "@/lib/finder/hand-off";
import { MAX_ZIPS } from "@/lib/finder/start";
import { typedZips } from "@/lib/finder/zips";
import { linkBoxNote } from "@/lib/usage/progress";
import type { NextRun } from "@/lib/usage/limits";

/**
 * Home's "Start here": the two ways a house comes into RenoFlip, side by side, each a form that works.
 *
 *   Find flips in my area    ZIP codes, then Find deals opens with them filled in. Nothing is searched from here:
 *                            the search (and what it may use) is Find deals' own button.
 *   Check a house I found    a listing link, then the analysis opens with it and starts, once: the press here is the
 *                            run, as it has been since the Overview's box (lib/finder/hand-off.ts). It uses one of the
 *                            month's full analyses, and the button and the line under it say so.
 *
 * `finder`: real sold prices are connected, so Find deals can search. `left`: the full analyses left this month, when
 * the month could be read. `off`: full analyses are switched off on this site (a month of 0), which is not "used up".
 */
export function HomeStart({ finder, left, off = false, next = null, returning }: { finder: boolean; left: number | null; off?: boolean; next?: NextRun | null; returning: boolean }) {
  return (
    <section id="start" aria-labelledby="start-title" className="scroll-mt-24" data-home-start>
      <div className="mb-4">
        <h2 id="start-title" className="text-xl font-bold tracking-tight text-ink-900">
          {returning ? "Start another house" : "Start here"}
        </h2>
        <p className="mt-1 text-sm text-ink-500">Two ways to bring a house in. Pick the one that fits.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <FindWay finder={finder} />
        <CheckWay left={left} off={off} next={next} />
      </div>
    </section>
  );
}

function WayCard({ way, icon, title, what, children }: { way: "find" | "check"; icon: IconName; title: string; what: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[14px] border border-ink-200 bg-white p-5 sm:p-6" data-home-way={way}>
      <div className="flex items-start gap-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#fff1ea] text-[#b9411d]">
          <Icon name={icon} className="h-[22px] w-[22px]" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[19px] font-bold leading-snug tracking-[-0.03em] text-ink-900">{title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-700">{what}</p>
        </div>
      </div>
      <div className="mt-5 flex flex-1 flex-col justify-end">{children}</div>
    </div>
  );
}

function FindWay({ finder }: { finder: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const { zips, bad, more } = typedZips(text, MAX_ZIPS);
    if (bad.length > 0) return setError(`“${bad[0]}” is not a ZIP code. A ZIP code has five digits, like 98103.`);
    if (zips.length === 0) return setError("Type a ZIP code: five digits, like 98103.");
    // More than the finder takes: said, not searched as if the first five were all.
    if (more > 0) return setError(`Up to ${MAX_ZIPS} ZIP codes at a time: you typed ${zips.length + more}.`);
    // The codes only fill in the finder's form (lib/finder/start.ts): the search is its own button there.
    router.push(`/app/find?zips=${zips.join(",")}`);
  }

  return (
    <WayCard
      way="find"
      icon="map"
      title="Find flips in my area"
      what="RenoFlip lists homes for sale in your ZIP codes and gives each a first look: what homes like it sold for, and what that would leave you at the asking price."
    >
      {finder ? (
        <form onSubmit={submit} noValidate data-home-find>
          <label htmlFor="home-zips" className="mb-2 block text-sm font-semibold text-ink-900">
            ZIP codes <span className="font-normal text-ink-500">(up to {MAX_ZIPS})</span>
          </label>
          <div className="flex flex-col gap-2 rounded-[8px] border border-[#d3d8d4] bg-white p-1.5 focus-within:border-ink-950 sm:flex-row sm:items-center">
            <span className="flex flex-1 items-center gap-2.5 pl-3">
              <Icon name="pin" className="h-5 w-5 text-[#6d767a]" />
              <input
                id="home-zips"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(null);
                }}
                inputMode="numeric"
                autoComplete="off"
                placeholder="98103, 98117"
                aria-describedby={error ? "home-zips-error home-zips-note" : "home-zips-note"}
                aria-invalid={error ? true : undefined}
                className="w-full min-w-0 bg-transparent py-2.5 text-sm text-ink-900 outline-none placeholder:text-[#6d767a]"
                data-home-zips
              />
            </span>
            <button type="submit" className="btn-accent">
              Open Find deals
            </button>
          </div>
          {error && (
            <p id="home-zips-error" role="alert" className="mt-2 text-sm text-bad">
              {error}
            </p>
          )}
          <p id="home-zips-note" className="mt-3 text-xs leading-relaxed text-ink-500">
            Find deals opens with your ZIP codes filled in. Nothing is searched until you press Find deals there, and it says what a search may use first.
          </p>
        </form>
      ) : (
        <p className="rounded-[10px] bg-[#f6f7f3] p-4 text-sm leading-relaxed text-ink-700" data-home-find-off>
          Find deals needs real sold prices, and they are not connected on this site, so it cannot search. Checking one house works.
        </p>
      )}
    </WayCard>
  );
}

function CheckWay({ left, off, next }: { left: number | null; off: boolean; next: NextRun | null }) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const url = link.trim();
    if (url.length > 2_000 || !/^https?:\/\/\S+$/i.test(url)) {
      setError("Paste the listing's web address: it starts with https://");
      return;
    }
    // The note this browser keeps for two minutes is what starts the analysis there, once (lib/finder/hand-off.ts).
    noteFullAnalysis(browserNotes(), url, Date.now());
    router.push(`/app/analyze?link=${encodeURIComponent(url)}`);
  }

  return (
    <WayCard
      way="check"
      icon="link"
      title="Check a house I found"
      what="Paste the listing's link. RenoFlip reads its photos room by room and tells you what to offer, what to put in and what you would make."
    >
      <form onSubmit={submit} noValidate data-quick-start>
        <label htmlFor="home-link" className="mb-2 block text-sm font-semibold text-ink-900">
          Listing link
        </label>
        <div className="flex flex-col gap-2 rounded-[8px] border border-[#d3d8d4] bg-white p-1.5 focus-within:border-ink-950 sm:flex-row sm:items-center">
          <span className="flex flex-1 items-center gap-2.5 pl-3">
            <Icon name="link" className="h-5 w-5 text-[#6d767a]" />
            <input
              id="home-link"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setError(null);
              }}
              inputMode="url"
              autoComplete="off"
              placeholder="A Zillow, Redfin or Realtor.com link"
              aria-describedby={error ? "home-link-error home-link-note" : "home-link-note"}
              aria-invalid={error ? true : undefined}
              className="w-full min-w-0 bg-transparent py-2.5 text-sm text-ink-900 outline-none placeholder:text-[#6d767a]"
              data-quick-start-link
            />
          </span>
          <button type="submit" className="btn-accent">
            Analyze this house
          </button>
        </div>
        {error && (
          <p id="home-link-error" role="alert" className="mt-2 text-sm text-bad">
            {error}
          </p>
        )}
        <div id="home-link-note" className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs leading-relaxed text-ink-500">
          <span data-home-check-note>
            {linkBoxNote(left, off, next)}
          </span>
          <Link href="/app/analyze" className="inline-flex items-center gap-1 font-semibold text-ink-950 underline-offset-4 hover:underline" data-home-photos>
            Or use photos <Icon name="chevron-right" className="h-3.5 w-3.5" />
          </Link>
        </div>
      </form>
    </WayCard>
  );
}
