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
 * Home's start box (the design concept of 2026-12-01: "Start with a listing. Or explore an area."): the two ways a
 * house comes into RenoFlip as two tabs, each a form that works.
 *
 *   Paste a link     a listing link, then the analysis opens with it and starts, once: the press here is the run, as
 *                    it has been since the Overview's box (lib/finder/hand-off.ts). It uses a full analysis (the free
 *                    one, the plan's, or a single analysis bought), and the line under it says which.
 *   Browse by ZIP    ZIP codes, then Find deals opens with them filled in. Nothing is searched from here: the search
 *                    (and what it may use) is Find deals' own button. A ZIP search sold on its own is not built: this
 *                    opens today's Find deals, as it says.
 *
 * `finder`: real sold prices are connected, so Find deals can search. `left`: the full analyses left, when they could
 * be read. `off`: full analyses are switched off on this site, which is not "used up".
 */
export function HomeStart({ finder, left, off = false, next = null, returning }: { finder: boolean; left: number | null; off?: boolean; next?: NextRun | null; returning: boolean }) {
  const [tab, setTab] = useState<"check" | "find">("check");
  const tabs: { key: "check" | "find"; label: string; icon: IconName }[] = [
    { key: "check", label: "Paste a link", icon: "link" },
    { key: "find", label: "Browse by ZIP", icon: "pin" },
  ];
  // Left and right move between the tabs, as in any tab list.
  function onKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const other = tab === "check" ? "find" : "check";
    setTab(other);
    document.getElementById(`home-tab-${other}`)?.focus();
  }
  return (
    <section id="start" aria-labelledby="start-title" className="scroll-mt-24 overflow-hidden rounded-[16px] border border-desk-line bg-white" data-home-start>
      <div className="px-5 pb-5 pt-6 sm:px-7">
        <p id="start-title" className="text-[13px] font-bold text-ink-500">
          {returning ? "Start another house" : "Start here"}
        </p>
        <p className="mt-2 text-[24px] font-bold leading-tight tracking-[-0.04em] text-ink-950 sm:text-[28px]">
          Start with a listing.{" "}
          <span className="text-ink-500">Or explore an area.</span>
        </p>
      </div>
      <div role="tablist" aria-label="Ways to bring a house in" className="flex gap-1 border-y border-desk-line bg-desk px-3 sm:px-5" onKeyDown={onKey}>
        {tabs.map((t) => {
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              id={`home-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`home-panel-${t.key}`}
              tabIndex={on ? 0 : -1}
              onClick={() => setTab(t.key)}
              className={`relative -mb-px inline-flex min-h-12 items-center gap-2 border-b-[3px] px-4 text-sm font-bold transition-colors duration-150 motion-reduce:transition-none ${on ? "border-shell-900 text-ink-950" : "border-transparent text-ink-500 hover:text-ink-950"}`}
              data-home-tab={t.key}
            >
              <Icon name={t.icon} className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>
      <div id="home-panel-check" role="tabpanel" aria-labelledby="home-tab-check" hidden={tab !== "check"} className="rf-fade-in">
        <CheckWay left={left} off={off} next={next} />
      </div>
      <div id="home-panel-find" role="tabpanel" aria-labelledby="home-tab-find" hidden={tab !== "find"} className="rf-fade-in">
        <FindWay finder={finder} />
      </div>
    </section>
  );
}

/** One tab's panel: what it does in a line, then its form. */
function WayCard({ way, title, what, children }: { way: "find" | "check"; title: string; what: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-6 sm:px-7" data-home-way={way}>
      <h3 className="text-[16px] font-bold leading-snug tracking-[-0.02em] text-ink-900">{title}</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-700">{what}</p>
      <div className="mt-5">{children}</div>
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
