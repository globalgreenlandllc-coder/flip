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
 * Whether a result came from real sold prices (the estimate built on them
 * has not been measured against completed flips: the name is from when every
 * such result said UNTESTED and none was a GO). Since 2026-11-30 such a
 * result carries a small "est." on every figure that rests on the resale
 * estimate (components/ui/demo.tsx EstMark) and says how solid its own
 * comparable sales are; its verdict is the numbers' own where they are
 * solid, and CHECK THE COMPS where they are weak (lib/engine/gate.ts).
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
 * may say the result was built on real sold prices: then the result says it
 * is an estimate wherever it is shown, and is put through the gate again
 * before it is stored, so weak comparable sales are never kept as a GO. It may hold no sold prices at all: then it is
 * worked out again from its base before it is stored, on the person's own
 * resale value or none yet, and can never be a GO either. Whatever else it
 * says, the result is saved as a demo and marked DEMO. So nothing can be saved that a screen would show as
 * a verdict with no mark on it.
 */
export function providerToSave(claimed: unknown, verdict: unknown, realDataOn: boolean): "synthetic" | "rentcast" | "none" | null {
  // A result with no sold prices behind it (the person's own resale value, or none yet). Only where real data is
  // connected: a deployment without it has nothing but the demo. Its numbers are worked out again by the server before
  // they are stored (app/app/deals/actions.ts), so a GO cannot be saved from it either.
  if (realDataOn && claimed === "none") return verdict === "GO" ? null : "none";
  if (!(realDataOn && claimed === "rentcast")) return "synthetic";
  // A result on real sold prices may be a GO since 2026-11-30 (where its comparable sales are solid). Whether THIS one
  // may is not the browser's to say: the action that saves it puts the report through the gate again first
  // (lib/engine/gate.ts withGate, app/app/deals/actions.ts), so weak comparable sales are never stored as a GO.
  return "rentcast";
}

export const DEMO_WARNING = {
  analysis: "Demo numbers. The sales and property records behind this result are made up, so the resale value, ceiling, max offer, profit and verdict are not real. Only the photo reading is real.",
  quick: "Demo numbers. The house and the sales behind this result are made up. Use it to see how the deal math reacts, not to price a real house.",
  list: "Demo numbers. Deals marked DEMO were worked out from made-up sales and property records, so their resale value, max offer, profit and verdict are not real.",
};

/**
 * Said under the DEMO list banner only where real sold prices are connected (since 2026-11-30 nothing is made up
 * there): a demo deal saved earlier stays a demo, and a new analysis of the house is a new deal, a real one.
 */
export const DEMO_LIST_WHERE_REAL = "A new analysis of the same house gives a real result: RenoFlip no longer fills in made-up sales.";

/**
 * What a result on real sold prices says of itself (2026-11-30, "Confidence per house"): nothing in a box and no line
 * about an accuracy test. Each result shows how solid its own comparable sales are (lib/engine/confidence.ts), and its
 * figures carry "est.". That the method has not been measured against completed flips is said in the FAQ and the
 * README, where it belongs to every result alike.
 */
export const REAL_NOTE = {
  list: "Deals marked est. are estimates from real sold prices. Each one says how solid its own comparable sales are.",
  /** What "est." means, for a title or a screen reader. */
  mark: "An estimate, worked from real sold prices near the house",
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
    "An estimate from real sold prices near this house. The property record and the sold homes behind this result are real public records; the method that turns them into a resale value has not been measured against completed flips yet, and its adjustment rates are placeholders. The result says how solid its own comparable sales are (its confidence): where they are weak, the offer and the profit are worked from no more than the low end of the resale range, and where the numbers still work the verdict says CHECK THE COMPS, not GO.",
  list: REAL_NOTE.list,
};
