/**
 * Why a full analysis gave no result (2026-12-05, the owner, looking at Admin → Users & money: "why is it failed for
 * users? Check what is wrong"). Until then a run recorded only that it failed, not why: the reason was in the answer
 * the person saw and in the server's log, and nowhere an admin could read it. Now the run keeps a short code for it
 * (UsageRun.why), and the admin page says it in words.
 *
 * A code, never the person's own text: no address, no link, nothing typed.
 */
export const RUN_WHYS = [
  // Not a failure: the listing site would not let the server read the link, and the person was asked how to go on
  // (2026-12-05, lib/listing/refused.ts). "needs-choice": how much work the house needs (its address is known);
  // "needs-address": the link does not say which house it is (or not its ZIP code), so its address is asked for too;
  // "needs-price": photos came with it, and the asking price was not in the records. A run that went on from there
  // is a run of its own.
  "needs-choice",
  "needs-address",
  "needs-price",
  // Before the photos are read (nothing is charged).
  // (Kept on runs of 2026-12-05 only, before a refused link asked the person how to go on: the listing site would not
  // let the server read the page, and no photos came any other way.)
  "blocked-no-address",
  "blocked-not-found",
  "two-houses", // the page that was read and the link are two different houses
  "finder-no-photos", // a home from Find deals: no photos could be found for it by its address
  "photos-not-fetched", // the listing gave photo links, and none could be fetched
  "no-photos", // nothing came with the run: no photos, no page, no link that could be read
  "no-price", // no asking price: the listing did not give one and none was typed
  "not-a-house", // public records say it is not a single home
  "no-size", // no sold prices and no living area: the renovation cannot be priced
  "no-comps", // no sold homes to price it from
  // The AI was asked.
  "ai-no-answer", // the AI service did not answer (nothing is charged)
  "ai-unusable", // the AI answered, and its answer could not be used
  // After the result was worked out.
  "not-kept", // the free report could not be saved to My deals
  "error", // something failed on our side
] as const;
export type RunWhy = (typeof RUN_WHYS)[number];

export const isRunWhy = (v: unknown): v is RunWhy => typeof v === "string" && (RUN_WHYS as readonly string[]).includes(v);

/** The reason in words, for an admin. `site`: the listing site the run started from, where it is known. */
export function whyWords(why: RunWhy, site: string | null): string {
  switch (why) {
    case "needs-choice":
      return `${site ?? "The listing site"} would not let RenoFlip read the listing page, so the person was asked how much work the house needs`;
    case "needs-address":
      return `${site ?? "The listing site"} would not let RenoFlip read the listing page, and the link does not say which house it is, so the person was asked for its address`;
    case "needs-price":
      return `${site ?? "The listing site"} would not let RenoFlip read the listing page, and the for-sale records did not have its price, so the person was asked for the asking price`;
    case "blocked-no-address":
      return `${site ?? "The listing site"} would not let RenoFlip read the listing page, and the link does not say the home's address, so it could not be looked for elsewhere`;
    case "blocked-not-found":
      return `${site ?? "The listing site"} would not let RenoFlip read the listing page, and the home was not found on the sites RenoFlip can read`;
    case "two-houses":
      return "the page that was read and the link were two different houses";
    case "finder-no-photos":
      return "no photos could be found for this home from Find deals";
    case "photos-not-fetched":
      return "the listing's photos could not be fetched";
    case "no-photos":
      return "no photos came with it";
    case "no-price":
      return "no asking price: the listing did not give one";
    case "not-a-house":
      return "public records say it is not a single home";
    case "no-size":
      return "no sold prices and no living area were found for the house";
    case "no-comps":
      return "no sold homes nearby could be used to price it";
    case "ai-no-answer":
      return "the AI service did not answer";
    case "ai-unusable":
      return "the AI's answer could not be used";
    case "not-kept":
      return "the report could not be saved to My deals";
    case "error":
      return "something failed on our side";
  }
}

/** The run stopped to ask the person something: it did not fail. */
export const ASKING_WHYS = ["needs-choice", "needs-address", "needs-price"] as const satisfies readonly RunWhy[];
export const isAsking = (why: unknown): boolean => (ASKING_WHYS as readonly unknown[]).includes(why);

/** What would help, in a few words, for the reasons an admin can do something about; null for the rest. */
export function whyHelp(why: RunWhy): string | null {
  if (why === "blocked-no-address" || why === "blocked-not-found") return "The person pasted a link the site does not let a server open. They can use the browser button, paste the page, or drag the photos in.";
  if (why === "no-photos" || why === "photos-not-fetched" || why === "finder-no-photos") return "The run had no photos to read.";
  if (why === "ai-no-answer" || why === "ai-unusable" || why === "error" || why === "not-kept") return "This one is ours to look at.";
  return null;
}
