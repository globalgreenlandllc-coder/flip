/**
 * What Admin → Listing sources shows of each site's answer (lib/listing/sources.ts): the words and the row, apart from
 * the sites and their reading, so the page in the browser takes only these. Pure.
 */

/** What a site's answer means, in the owner's words. */
export type SourceVerdict = "works" | "blocked" | "not-this-home" | "no-photos" | "not-found" | "robots" | "no-way" | "needs-mls" | "failed" | "out-of-time";

export const VERDICT_WORDS: Record<SourceVerdict, string> = {
  works: "works",
  blocked: "blocked",
  "not-this-home": "not this home",
  "no-photos": "no photos",
  "not-found": "not found",
  robots: "robots.txt disallows",
  "no-way": "no allowed way to find it",
  "needs-mls": "needs the MLS number",
  failed: "did not answer",
  "out-of-time": "not tried: out of time",
};

/** One site's line of the table. */
export interface SourceRow {
  id: string;
  label: string;
  host: string;
  method: string;
  verdict: SourceVerdict;
  /** One short sentence: what happened. */
  why: string;
  /** The last address asked (or the one robots.txt disallowed), when any. */
  tried: string | null;
  /** Its HTTP status, when it answered. */
  status: number | null;
  photos: number;
  /** The address the page gave, when it gave one. */
  pageAddress: string | null;
  /** Page requests made (robots.txt not counted). */
  requests: number;
  ms: number;
}
