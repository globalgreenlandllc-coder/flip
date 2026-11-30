/**
 * No imports on purpose: screens that only need to know "is this a demo?"
 * (client components included) take it from here without pulling the data
 * providers into their bundle.
 */

/**
 * Whether a result came from made-up market data. Every price the app shows
 * from such a result carries the word DEMO (components/ui/demo.tsx): no
 * number is presented as real unless real, dated sales are behind it. A
 * result that does not say where it came from was made before real data
 * existed, so it is a demo too.
 */
export function isDemoProvider(name: string | null | undefined): boolean {
  return !name || name === "synthetic";
}

/**
 * Whether a result came from real sold prices that flip's method has not
 * been accuracy-tested on. That is every real result today: no area has
 * passed the test yet. Such a result says so once, at its top, carries a
 * small "est." on every figure that rests on the resale estimate
 * (components/ui/demo.tsx EstMark), and can never be a GO
 * (lib/engine/gate.ts). Until 2026-11-30 each such figure carried the word
 * UNTESTED, which read as "not real" (the owner).
 */
export function isUntestedProvider(name: string | null | undefined): boolean {
  return name === "rentcast";
}

/**
 * Whether a result has no sold prices behind it at all: a data provider is
 * connected and gave none for the house (lib/data/house-data.ts noSales), or
 * the person ran their own numbers (Quick numbers). Nothing in it is made
 * up; its resale value is the one the person entered, or none yet
 * (lib/engine/own-resale.ts), and it can never be a GO either.
 */
export function isNoSalesProvider(name: string | null | undefined): boolean {
  return name === "none";
}

/** The verdict column of a saved deal that has no resale value yet (no deal has been worked out). */
export const NEEDS_RESALE = "NEEDS RESALE";

/**
 * What a result the browser sends back to be saved is saved as, or null when
 * it may not be saved at all.
 *
 * While this server has only made-up market data, nothing it saves can be
 * anything but a demo, whatever the browser says. With real data connected,
 * the browser's word is all there is for a result it computed earlier. It
 * may say the result was built on real sold prices: then the result is
 * marked UNTESTED wherever it is shown, and can never be a GO (no area has
 * passed its accuracy test). Whatever else it says, the result is saved as a
 * demo and marked DEMO. So nothing can be saved that a screen would show as
 * a verdict with no mark on it.
 */
export function providerToSave(claimed: unknown, verdict: unknown, realDataOn: boolean): "synthetic" | "rentcast" | "none" | null {
  // A result with no sold prices behind it (the person's own resale value, or none yet). Only where real data is
  // connected: a deployment without it has nothing but the demo. Its numbers are worked out again by the server before
  // they are stored (app/app/deals/actions.ts), so a GO cannot be saved from it either.
  if (realDataOn && claimed === "none") return verdict === "GO" ? null : "none";
  if (!(realDataOn && claimed === "rentcast")) return "synthetic";
  return verdict === "GO" ? null : "rentcast";
}

export const DEMO_WARNING = {
  analysis: "Demo numbers. The sales and property records behind this result are made up, so the resale value, ceiling, max offer, profit and verdict are not real. Only the photo reading is real.",
  quick: "Demo numbers. The house and the sales behind this result are made up. Use it to see how the deal math reacts, not to price a real house.",
  list: "Demo numbers. Deals marked DEMO were worked out from made-up sales and property records, so their resale value, max offer, profit and verdict are not real. Analyze the same house again to replace them: RenoFlip no longer fills in made-up sales.",
};

/** The one note at the top of a result built on real sold prices (the owner's wording, 2026-11-30). */
export const REAL_NOTE = {
  analysis: "Estimate from real sold prices near this house. Check the comps before you offer.",
  /** Added where the resale is what the planned work reaches, worked out with placeholder shares of what each part adds. */
  plan: "The resale after this plan is an estimate of what the work adds, from placeholder rates.",
  list: "Deals marked est. are estimates from real sold prices. The estimate has not been accuracy-tested yet, so none of them is a GO.",
  /** What "est." means, for a title or a screen reader. */
  mark: "An estimate from real sold prices; not yet accuracy-tested for this area",
};

/** What a result with no sold prices behind it says of itself. */
export const NO_SALES_NOTE = {
  analysis: "No sold prices could be found for this house, so RenoFlip has not estimated its resale value, and nothing here is made up in their place. What you see is the photo reading and the renovation's cost. Enter the resale value you expect after the work to see what to offer and what you would make. This analysis counted toward your month: the photos were read.",
  comps: "There are no comparable sales for this house",
  quick: "Your own numbers. RenoFlip looked nothing up for these: the resale value and the renovation are the ones you entered, so nothing here is checked against sold homes.",
};

/** The longer account of a result on real sold prices: what the API sends as its `warning`, and what an export says. */
export const UNTESTED_WARNING = {
  analysis:
    "Estimate from real sold prices near this house; check the comps before you offer. The property record and the sold homes behind this result are real public records. The method that turns them into a resale value has not been tested against real completed flips in this area yet, and its adjustment rates are placeholders, so no result is a GO until the area passes its accuracy test.",
  list: REAL_NOTE.list,
};
