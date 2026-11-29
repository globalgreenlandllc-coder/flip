import Link from "next/link";
import type { ListingInfo } from "@/lib/listing/fetch-listing";
import { olderCopyWords } from "@/lib/listing/older-copy";
import { Icon } from "@/components/ui/icon";

/**
 * At the top of a result (and a saved deal), before its numbers: the listing was read from another site's copy, what
 * that copy held, and how to read the listing's own page instead (lib/listing/older-copy.ts). Stronger when the copy
 * had only a few photos. `priceUsed`: the asking price the analysis worked with (the copy's price is called that only
 * when it is). `canChangePrice`: the purchase price below can be changed (Deal Studio), so the note says to.
 */
export function OlderCopyNote({ listing, priceUsed, canChangePrice }: { listing?: ListingInfo | null; priceUsed: number; canChangePrice: boolean }) {
  const words = olderCopyWords(listing, priceUsed);
  if (!words) return null;
  return (
    <div
      className={`flex gap-3 rounded-[14px] border p-4 text-sm leading-relaxed text-ink-900 ${words.few ? "border-[#efb8a6] bg-[#fdebe5]" : "border-[#f0dcb4] bg-[#fff8ea]"}`}
      role={words.few ? "alert" : undefined}
      data-older-copy
      {...(words.few ? { "data-older-copy-few": true } : {})}
    >
      <Icon name="alert" className={`mt-0.5 h-5 w-5 shrink-0 ${words.few ? "text-[#b9411d]" : "text-tight"}`} />
      <div className="min-w-0 space-y-1.5">
        <p className="font-bold" data-older-copy-heading>
          {words.heading}
        </p>
        <p data-older-copy-body>{words.body}</p>
        <p data-older-copy-next>
          {words.next}
          {canChangePrice && words.priceHint ? ` ${words.priceHint}` : ""}{" "}
          <Link href="/app/extension" className="font-semibold underline print:no-underline">
            How to add the browser button
          </Link>
        </p>
      </div>
    </div>
  );
}
