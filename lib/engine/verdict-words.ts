/**
 * A verdict as it is worded for people (2026-12-02).
 *
 * The deal math's own name for "no profit at the price worked" is PASS, as an investor passes on a deal. On the page
 * it read as its opposite: a red card that loses $95,000 said "PASS", and the owner asked "why is it says pass when
 * it's not pass?". It is shown as NO GO, the plain opposite of GO. Only the word shown changes: the verdict kept with
 * a deal, sent by the API's own fields and matched in code stays "PASS", so nothing saved has to be rewritten.
 *
 * Pure: no React, no network.
 */
import type { Verdict } from "./types";

/** What is shown in place of a verdict's own name, where the two differ. */
const SHOWN: Partial<Record<Verdict, string>> = { PASS: "NO GO" };

/** The verdict in a line of text or on a small badge ("NO GO", "TIGHT"). A verdict this version does not know is shown as it is. */
export function verdictShort(verdict: string): string {
  return (SHOWN as Record<string, string | undefined>)[verdict] ?? verdict;
}

/** The verdict on a badge of its own: WORKS is always said with whose resale value it works by. */
export function verdictWord(verdict: string): string {
  return verdict === "WORKS" ? "WORKS BY YOUR RESALE VALUE" : verdictShort(verdict);
}

/**
 * A line of a result's reasons as it is shown. The first line names the verdict ("VERDICT: PASS. …"), and it is kept
 * with saved deals in those words: it is read with the word shown, whenever it was written.
 */
export function narrativeShown(line: string): string {
  return line.replace(/^VERDICT: PASS\./, "VERDICT: NO GO.");
}
