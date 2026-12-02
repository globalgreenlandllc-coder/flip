import type { DealSearchAnswer } from "@/lib/data/deal-finder";

/**
 * A home checked once stays checked, for as long as the same search is showing (the review of 2026-11-30).
 *
 * A closer look (POST /api/v1/deals/check) works the whole search out again from what was kept and marks only the homes
 * it was asked about, at most five a press. With more than five to check (the hot ones, then the ones whose comparable
 * sales to check), a second press would bring back the first press's homes as their first look, and offer them again,
 * forever. So the answer of a later press keeps each earlier closer look ("ok") of a home it was not asked about. What
 * came back for the homes it was asked about is taken as it is; a closer look that did not get through ("demo",
 * "skipped") is not kept: that home is offered again. A home told it is past what its ZIP code lets be checked
 * ("limit") stays told so too, or every press would offer it again and be refused again (the review of 2026-12-02).
 *
 * `before`: the answer that was showing when the press was made (the same search: the press sends that answer's own
 * search). `asked`: the homes this press asked about. Pure: the answers given are not changed.
 */
export function keepEarlierChecks<T extends Pick<DealSearchAnswer, "homes">>(next: T, before: Pick<DealSearchAnswer, "homes"> | null, asked: readonly string[]): T {
  if (!before) return next;
  const now = new Set(asked);
  const earlier = new Map(before.homes.filter((h) => h.checked?.status === "ok" || h.checked?.status === "limit").map((h) => [h.listing.id, h.checked!] as const));
  if (earlier.size === 0) return next;
  let kept = false;
  const homes = next.homes.map((h) => {
    if (now.has(h.listing.id) || h.checked?.status === "ok") return h;
    const was = earlier.get(h.listing.id);
    if (!was) return h;
    kept = true;
    return { ...h, checked: was };
  });
  return kept ? { ...next, homes } : next;
}
