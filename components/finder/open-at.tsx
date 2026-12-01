"use client";

/**
 * Where to open, under "Most to pay" (2026-12-01, the owner: how low to offer, from how long it has been on the
 * market, its history, overpricing and a falling market, "and just kind of give a brief explanation why"): the
 * opening offer and how far under the asking price it is, and behind "Why" the signals, each with its own figures, and
 * what could not be judged (lib/engine/offer-advice.ts). It says what it is: a rule of thumb, not a promise. The list
 * is made when "Why" opens (a search can show a thousand homes).
 */
import { useState } from "react";
import type { OfferAdvice } from "@/lib/engine/offer-advice";
import { offerLine, openWords } from "@/lib/engine/offer-advice";

export function OpenAt({ advice, inCard = false }: { advice: OfferAdvice | null; inCard?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!advice) return null;
  const signals = advice.reasons.filter((r) => r.code !== "room" && r.code !== "target");
  const tone = advice.beyond ? "text-bad" : advice.longShot ? "text-thin" : "text-ink-950";
  return (
    <div className={`${inCard ? "mt-3 rounded-lg border border-ink-200 p-3 text-left" : "mt-1.5 text-left"} text-xs`} data-finder-open-at={advice.open}>
      <div className={`font-semibold ${tone}`} data-finder-long-shot={advice.longShot ? "true" : undefined} data-finder-beyond={advice.beyond ? "true" : undefined}>
        {openWords(advice)}
      </div>
      <details className="mt-0.5" onClick={(e) => e.stopPropagation()} onToggle={(e) => setOpen(e.currentTarget.open)} data-finder-open-why>
        <summary className="cursor-pointer text-ink-500 underline">Why</summary>
        {open && (
          <div className="mt-1 space-y-1 text-ink-700">
            <p>{signals.length ? "What says the seller may take less, and what does not:" : "Nothing RenoFlip can see says the seller must take less:"}</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {advice.reasons.map((r) => (
                <li key={r.code} data-reason={r.code}>
                  {r.words}.
                </li>
              ))}
            </ul>
            {advice.unknown.length > 0 && <p className="text-ink-500" data-finder-open-unknown>Not known for this home: {advice.unknown.join("; ")}.</p>}
            <p className="text-ink-500">{offerLine(advice)}. A rule of thumb from these signals, not a promise: the seller decides.</p>
          </div>
        )}
      </details>
    </div>
  );
}
