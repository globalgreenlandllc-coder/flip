"use client";

/**
 * What a person sees when the listing site would not let RenoFlip read their link (2026-12-05). Until then it was
 * three ways in that all needed setting something up (install the browser button, copy the page, drag the photos);
 * the first real sign-ups, on Zillow, Homes.com and Redfin links, left there without a result, and the owner said:
 * "users will never set it up."
 *
 * Now the run goes on. The home was looked for by its address in the for-sale records (lib/listing/refused.ts), so the
 * panel says which home it is and asks the one thing still needed: how much work the house needs. One tap gives the
 * result, worked on that choice, with no photos read (the result says so, and is never a GO). Where the records had no
 * price, or the link did not say the whole address, those are asked for too. With photos in the form (added here or
 * above, from a phone or a computer) the one button reads them instead. The ways that need a computer are folded away
 * at the foot.
 *
 * It stays, with what is typed in it, while the run it started goes: a run that is turned away leaves it to correct.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import type { FinderRepair } from "@/lib/engine/types";
import { REPAIRS, REPAIR_NAME, repairWords } from "@/lib/finder/no-photos";
import type { ListingInfo } from "@/lib/listing/fetch-listing";
import { tidyAddress, wholeAddress } from "@/lib/listing/refused";

/** What an asking price may be (lib/listing/listing-facts.ts keeps a listing's price to the same). */
const PRICE = { min: 1_000, max: 100_000_000 };

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export interface GoOn {
  repair?: FinderRepair;
  /** Typed here, when the records had none. */
  price?: number;
  /** Typed here, when the link did not say the home's whole address. */
  address?: string;
}

export function RefusedPanel({
  home,
  photos,
  formPrice,
  busy,
  usesFree,
  onGo,
  onAddPhotos,
  onPaste,
}: {
  /** The home as the server found it (lib/listing/refused.ts): its link, its address and what the for-sale records gave. */
  home: ListingInfo;
  /** How many photos the form holds (files added and photo links): they are read when there are any. */
  photos: number;
  /** The asking price typed in the form's own field, when there is one: not asked for again here. */
  formPrice: number | null;
  /** A run is under way: nothing here can start another. */
  busy: boolean;
  /** The next run would use the person's free analysis: said before they choose. */
  usesFree: boolean;
  onGo: (go: GoOn) => void;
  onAddPhotos: (files: FileList | null) => void;
  /** A whole listing page pasted (the form's own handler). */
  onPaste: (e: React.ClipboardEvent) => void;
}) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLElement>(null);
  // It appears under the form, below the button that was pressed: brought into view, and said to a screen reader, so
  // the answer to the press is not missed (on a phone it would be off the screen).
  useEffect(() => {
    box.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    box.current?.focus({ preventScroll: true });
  }, []);
  // The whole address is needed, its ZIP code too (a Homes.com link gives none): what the link did say is put in the
  // box, for the person to finish.
  const needsAddress = !wholeAddress(home.address);
  const knownPrice = home.price ?? formPrice;
  const needsPrice = !knownPrice;
  const [address, setAddress] = useState(needsAddress ? (home.address ?? "") : "");
  const [price, setPrice] = useState("");
  const [problem, setProblem] = useState<{ field: "address" | "price"; words: string } | null>(null);
  const facts = [knownPrice ? money(knownPrice) : null, home.beds ? `${home.beds} bd` : null, home.baths ? `${home.baths} ba` : null, home.sqft ? `${home.sqft.toLocaleString("en-US")} sq ft` : null].filter(Boolean).join(" · ");
  const zip = (needsAddress ? address : (home.address ?? "")).match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? null;
  const these = photos === 1 ? "this photo" : `these ${photos} photos`;

  /** What was typed, checked: what to go on with, or null with the first problem said under its field. */
  const typed = (): Pick<GoOn, "price" | "address"> | null => {
    const out: Pick<GoOn, "price" | "address"> = {};
    if (needsAddress) {
      if (!wholeAddress(address)) {
        setProblem({ field: "address", words: "Type the home's address with its city, state and ZIP code. For example: 12 Oak Ave, Tacoma, WA 98402." });
        return null;
      }
      out.address = tidyAddress(address);
    }
    if (needsPrice) {
      const n = Number(price.replace(/[^0-9.]/g, ""));
      if (!(n >= PRICE.min && n <= PRICE.max)) {
        setProblem({ field: "price", words: n > PRICE.max ? "That asking price is too high to be a house's. Type it in dollars, for example 450000." : "Type the asking price from the listing, in dollars." });
        return null;
      }
      out.price = Math.round(n);
    }
    setProblem(null);
    return out;
  };

  return (
    <section ref={box} tabIndex={-1} aria-labelledby={`${id}-title`} aria-busy={busy || undefined} className="card scroll-mt-24 border-amber-200 p-5 outline-none sm:p-6" data-refused={home.host}>
      <h2 id={`${id}-title`} className="text-lg font-bold tracking-tight text-ink-950">
        {home.host || "This site"} does not let RenoFlip open its listings
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-700" data-refused-home>
        {home.address && !needsAddress ? (
          <>
            No problem. This is the home: <strong className="font-semibold text-ink-950">{home.address}</strong>
            {facts ? <> · {facts}</> : null}.{needsPrice ? " Its asking price was not in the records: type it below." : ""}
          </>
        ) : home.address ? (
          <>
            No problem. The link says this is <strong className="font-semibold text-ink-950">{home.address}</strong>, without its ZIP code: add the ZIP code below{needsPrice ? ", and type the asking price" : ""}.
          </>
        ) : (
          `No problem. The link does not say which home it is, so type its address${needsPrice ? " and asking price" : ""} below.`
        )}
      </p>

      {(needsAddress || needsPrice) && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {needsAddress && (
            <div className="sm:col-span-2">
              <label htmlFor={`${id}-address`} className="label">
                The home&apos;s address
              </label>
              <input
                id={`${id}-address`}
                className="input input-write"
                placeholder="12 Oak Ave, Tacoma, WA 98402"
                autoComplete="off"
                readOnly={busy}
                value={address}
                aria-invalid={problem?.field === "address" ? true : undefined}
                aria-describedby={problem?.field === "address" ? `${id}-problem` : undefined}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setProblem((p) => (p?.field === "address" ? null : p));
                }}
                data-refused-address
              />
            </div>
          )}
          {needsPrice && (
            <div>
              <label htmlFor={`${id}-price`} className="label">
                Asking price
              </label>
              <input
                id={`${id}-price`}
                className="input input-write"
                placeholder="$450,000"
                inputMode="numeric"
                autoComplete="off"
                readOnly={busy}
                value={price}
                aria-invalid={problem?.field === "price" ? true : undefined}
                aria-describedby={problem?.field === "price" ? `${id}-problem` : undefined}
                onChange={(e) => {
                  setPrice(e.target.value);
                  setProblem((p) => (p?.field === "price" ? null : p));
                }}
                data-refused-price
              />
            </div>
          )}
        </div>
      )}
      {problem && (
        <p id={`${id}-problem`} role="alert" className="mt-2 text-sm font-semibold text-bad" data-refused-problem={problem.field}>
          {problem.words}
        </p>
      )}

      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onAddPhotos(e.target.files);
          e.target.value = "";
        }}
        data-refused-files
      />

      {photos > 0 ? (
        // Photos are in the form: they are what is read. (The three choices are for a result without photos, and a
        // tap on one would read the photos all the same.)
        <>
          <h3 className="mt-5 text-[15px] font-bold text-ink-950" data-refused-ask="photos">
            Your {photos === 1 ? "photo is" : `${photos} photos are`} ready: the AI reads {photos === 1 ? "it" : "them"}
          </h3>
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              className="btn-accent min-h-[48px] px-5"
              disabled={busy}
              onClick={() => {
                const more = typed();
                if (more) onGo(more);
              }}
              data-refused-with-photos
            >
              Analyze with {these}
            </button>
            <button type="button" className="btn-secondary min-h-[48px]" disabled={busy} onClick={() => picker.current?.click()} data-refused-add-photos>
              <Icon name="camera" className="h-4 w-4" />
              Add more photos
            </button>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-ink-500" data-refused-note>
            RenoFlip reads the house from {these} and works the deal out from public records and sold prices nearby.{usesFree ? " It uses your free analysis." : ""} For a first look without photos, take them out of the form above.
          </p>
        </>
      ) : (
        <>
          <h3 className="mt-5 text-[15px] font-bold text-ink-950" data-refused-ask="repair">
            Get your result now: how much work does the house need?
          </h3>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {REPAIRS.map((repair) => (
              <button
                key={repair}
                type="button"
                disabled={busy}
                onClick={() => {
                  const more = typed();
                  if (more) onGo({ repair, ...more });
                }}
                className="flex min-h-[72px] flex-col items-start gap-1 rounded-xl border border-ink-300 bg-white p-3.5 text-left transition-colors duration-150 hover:border-ink-950 hover:bg-[#fff7f3] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#b9411d] disabled:cursor-not-allowed disabled:opacity-55 motion-reduce:transition-none"
                data-refused-repair={repair}
              >
                <span className="text-[15px] font-bold text-ink-950">{REPAIR_NAME[repair]}</span>
                <span className="text-[13px] leading-snug text-ink-700">{repairWords(repair).replace(/^./, (c) => c.toUpperCase())}.</span>
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-ink-500" data-refused-note>
            RenoFlip works the deal out from public records, sold prices nearby and your choice. No photos are read this way, so the result is a first look and says so.{usesFree ? " It uses your free analysis." : ""}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-ink-100 pt-4">
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => picker.current?.click()} data-refused-add-photos>
              <Icon name="camera" className="h-4 w-4" />
              Add the listing&apos;s photos instead
            </button>
            <span className="text-xs text-ink-500">From your phone or computer. Screenshots of the listing&apos;s photos work too: the AI reads them.</span>
          </div>
        </>
      )}
      <p className="mt-3 text-sm text-ink-700">
        Or{" "}
        <Link href={zip ? `/app/find?zips=${zip}` : "/app/find"} className="font-semibold text-[#b9411d] underline underline-offset-2" data-refused-map>
          pick a home on RenoFlip&apos;s own map
        </Link>
        : homes for sale{zip ? ` in ${zip}` : ""}, analyzed from there with nothing to paste.
      </p>

      <details className="group mt-4 rounded-lg border border-ink-200 bg-desk px-3.5 py-2.5" data-refused-more>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-semibold text-ink-700 [&::-webkit-details-marker]:hidden">
          On a computer: two more ways
          <Icon name="chevron-down" className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" />
        </summary>
        <ol className="mt-3 space-y-3 text-sm text-ink-700">
          <li>
            <span className="font-medium text-ink-900">The browser button.</span> Install it once and it reads listing pages through your own browser.{" "}
            <Link href="/app/extension" className="font-semibold text-[#b9411d] underline underline-offset-2">
              Get the browser button
            </Link>
          </li>
          <li>
            <span className="font-medium text-ink-900">Copy the page.</span>{" "}
            {home.url ? (
              <a href={home.url} target="_blank" rel="noreferrer" className="underline">
                Open the listing
              </a>
            ) : (
              "Open the listing"
            )}
            , select all of it, copy it, then click the box below and paste.
            <div tabIndex={0} onPaste={onPaste} className="mt-2 flex h-14 cursor-text items-center justify-center rounded-lg border-2 border-dashed border-ink-300 text-sm text-ink-500 focus:border-ink-950 focus:outline-none">
              Click here, then paste the copied page
            </div>
          </li>
        </ol>
      </details>
    </section>
  );
}
