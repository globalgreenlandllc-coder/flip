/**
 * A setup's list of homes in a few figures, for the three setups side by side (Find deals → Compare, 2026-12-02): how
 * many homes its price range holds, how many of them are hot, to check the comps of, or warm, and its most promising
 * home. All of it is counted from the answer the setup's own search gave: nothing is worked out again here, and
 * nothing is looked up.
 */
import { HEAT_RANK, heatShown, type Heat } from "@/lib/engine/heat";
import type { ScreenResult } from "@/lib/engine/screen";
import type { DealSearchAnswer, FoundHome } from "@/lib/data/deal-finder";

/** The numbers a home is shown with: its closer look's when it has had one, its first look's otherwise. */
export const shownScreen = (h: FoundHome): ScreenResult => (h.checked?.status === "ok" && h.checked.screen ? h.checked.screen : h.screen);

/**
 * The most promising first, by the numbers shown (lib/engine/screen.ts byPromise, on a closer look's figures once a home
 * has had one): hot, then the ones to check the comps of, warm, no profit, and the ones that cannot be valued; within
 * each, the most profit first. The server sends them in this order; a closer look can move a home down.
 */
export const byShownPromise = (a: FoundHome, b: FoundHome) => HEAT_RANK[heatShown(shownScreen(a))] - HEAT_RANK[heatShown(shownScreen(b))] || (shownScreen(b).profit ?? -Infinity) - (shownScreen(a).profit ?? -Infinity);

export interface SetupSummary {
  /** Was any of its ZIP codes read? False: nothing can be said of the setup, and `messages` says why. */
  read: boolean;
  /** Why a ZIP code could not be read, in the search's own words. */
  messages: string[];
  /** Homes for sale in its price range. */
  inRange: number;
  hot: number;
  check: number;
  warm: number;
  /** Its most promising home that leaves some profit at the asking price (hot, to check, or warm); null when none does. */
  best: { home: FoundHome; screen: ScreenResult; heat: Heat } | null;
}

export function summarize(answer: Pick<DealSearchAnswer, "connected" | "areas" | "homes" | "inRange">): SetupSummary {
  const read = answer.connected && answer.areas.some((a) => a.status === "ok");
  const messages = answer.areas.flatMap((a) => (a.status !== "ok" && a.message ? [a.message] : []));
  const homes = [...answer.homes].sort(byShownPromise);
  const count = (heat: Heat) => homes.filter((h) => heatShown(shownScreen(h)) === heat).length;
  const first = homes.find((h) => {
    const heat = heatShown(shownScreen(h));
    return heat === "hot" || heat === "check" || heat === "warm";
  });
  return {
    read,
    messages,
    inRange: answer.inRange,
    hot: count("hot"),
    check: count("check"),
    warm: count("warm"),
    best: first ? { home: first, screen: shownScreen(first), heat: heatShown(shownScreen(first)) } : null,
  };
}

/** When the homes for sale behind an answer were read: the oldest read among its ZIP codes; null when none was read. */
export function readAtOf(answer: Pick<DealSearchAnswer, "areas">): string | null {
  const times = answer.areas.flatMap((a) => (a.status === "ok" && a.listings.readAt ? [a.listings.readAt] : []));
  return times.length ? times.reduce((oldest, t) => (t < oldest ? t : oldest)) : null;
}
