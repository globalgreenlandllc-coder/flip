/**
 * Changing a saved deal's payload without losing what somebody else changed in the meantime (2026-11-30).
 *
 * A deal's payload is one JSON text, and several things rewrite part of it: a picture added to the deal, a scenario
 * saved. Each used to read the text, change its own part and write the whole text back, so two at once (two pictures
 * drawn side by side by "Picture the whole house", or a picture landing while a scenario is saved) could both read the
 * same text and the second write would put back what the first had added to. Here a change is written only if the
 * payload is still the text that was read (`swap`: compare, then write, in one statement); if it is not, the change is
 * made again on the new text. No change is ever built on a stale read.
 *
 * Pure: the reading and the swapping are passed in (the Deal row in production, a variable in tests).
 */
export interface PayloadStore {
  /** The deal's payload text, or null when the deal is not there (or not this person's). */
  read(): Promise<string | null>;
  /** Write `next` if the payload is still exactly `was`. False: it has changed since it was read. */
  swap(was: string, next: string): Promise<boolean>;
  /**
   * For a store that writes the deal's columns with the payload (the resale value a person enters works them out
   * again): whether the columns this change worked out differ from those the row held when it was read. Then the
   * payload is written even when its text has not changed, so columns an older engine worked out are brought up to
   * date. Absent: the store writes the payload alone.
   */
  columnsStale?(): boolean;
}

/** The deal's columns a change of its payload may write with it (app/app/deals/actions.ts saveOwnResale). */
export interface DealColumnsChange {
  verdict: string;
  arv: number;
  maxOffer: number;
  profit: number;
}

/** The columns a change worked out differ from those the row holds (none held: they do). Null: the change writes none. */
export const columnsDiffer = (next: DealColumnsChange | null, held: DealColumnsChange | null): boolean =>
  next !== null && (held === null || next.verdict !== held.verdict || next.arv !== held.arv || next.maxOffer !== held.maxOffer || next.profit !== held.profit);

export type PayloadChange =
  /** The new payload text. */
  | { ok: true; next: string }
  /** The change cannot be made (the text does not read, or the result would be too large): nothing is written. */
  | { ok: false; why: string };

export type ChangeResult = "changed" | "missing" | "refused" | "busy";

/**
 * Apply `change` to the deal's payload. "missing": no such deal. "refused": `change` said no. "busy": the payload kept
 * changing under it for every try (it gives up rather than write over somebody's change).
 */
export async function changePayload(store: PayloadStore, change: (text: string) => PayloadChange | Promise<PayloadChange>, tries = 8): Promise<{ result: ChangeResult; why?: string }> {
  for (let i = 0; i < tries; i++) {
    const was = await store.read();
    if (was === null) return { result: "missing" };
    // The change may need to look something up (a scenario is priced from the server's list): it is worked on the
    // text read, and written only if the payload is still that text.
    const made = await change(was);
    if (!made.ok) return { result: "refused", why: made.why };
    // The same text: nothing to write, unless the columns written with it are out of date.
    if (made.next === was && !store.columnsStale?.()) return { result: "changed" };
    if (await store.swap(was, made.next)) return { result: "changed" };
  }
  return { result: "busy" };
}
