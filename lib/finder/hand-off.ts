/**
 * "Full analysis" in the deal finder, and "Analyze this house" in Home's box, open the analysis and it starts
 * by itself.
 *
 * What says it should start is not in the link: a link can be reloaded, gone back to, opened twice or sent by
 * anyone, and a run costs one of the person's analyses. It is a note this browser keeps for two minutes, keyed by the
 * home's address (the finder) or the listing link (Home): written when the button is pressed, taken by the
 * analysis page, once (components/analyzer.tsx). A page that finds no note fills the form and waits for the button.
 *
 * Each home's note is a storage entry of its own, written and taken alone: tabs opened together never write back a
 * note another tab has taken.
 */

/** The browser's own storage, as far as these notes use it. Any of it may throw; every use here is guarded. */
export type NoteStore = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
/** What `navigator.locks` offers, as far as taking a note uses it. */
export type NoteLocks = Pick<LockManager, "request">;

export const NOTE_PREFIX = "flip:full-analysis:";
/** How long a click's note waits for its tab: time to open it, and to sign in again if asked to. */
export const NOTE_MS = 2 * 60_000;
/**
 * The landing page's link box, pressed by someone who is not signed in yet (2026-12-01, for people who come from an
 * ad): the note waits while they create their account, an email code included, then starts the analysis once.
 * The longest a note may wait.
 */
export const SIGN_UP_NOTE_MS = 30 * 60_000;

/** A short fingerprint of a whole string (FNV-1a, twice over): for telling two long links apart, not for secrecy. */
function fingerprint(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x811c9dc5) + i;
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/**
 * One home, however its address is spaced or capitalised. An address is cut where the analysis page cuts a
 * handed-over address (160 characters): both sides have it only that far. A listing link is cut by nobody, and two
 * long links can share their first 160 characters (a site's long paths, a query that differs at the end): past that
 * length the whole link is in the key, as its fingerprint, so one link's click never starts another link's analysis.
 */
const noteKey = (given: string) => {
  const s = given.replace(/\s+/g, " ").trim();
  if (s.length <= 160 || !/^https?:\/\//i.test(s)) return NOTE_PREFIX + s.slice(0, 160).toLowerCase();
  return `${NOTE_PREFIX}${s.slice(0, 96).toLowerCase()}#${fingerprint(s)}`;
};

/**
 * A note's time, if it is still waiting: "<when>" waits two minutes (NOTE_MS), "<when>:<how long>" as long as it says,
 * never more than SIGN_UP_NOTE_MS.
 */
function fresh(kept: string | null, now: number): boolean {
  const m = kept === null ? null : /^(\d{1,16})(?::(\d{1,8}))?$/.exec(kept);
  if (!m) return false;
  const at = Number(m[1]);
  const wait = m[2] === undefined ? NOTE_MS : Math.min(Number(m[2]), SIGN_UP_NOTE_MS);
  return now >= at && now - at < wait;
}

/**
 * The finder: this home's "Full analysis" was clicked (or Home's box, or the landing page's: the address is then the
 * listing link). Notes no longer waiting are cleared on the way. `waitMs`: how long the note waits for its tab, two
 * minutes unless said; the landing page's box, for someone who has yet to sign up, says SIGN_UP_NOTE_MS.
 */
export function noteFullAnalysis(store: NoteStore | null, address: string, now: number, waitMs: number = NOTE_MS): void {
  if (!store || !address.trim()) return;
  try {
    sweepNotes(store, now);
    const wait = Math.max(1, Math.min(Math.round(waitMs), SIGN_UP_NOTE_MS));
    store.setItem(noteKey(address), wait === NOTE_MS ? String(now) : `${now}:${wait}`);
  } catch {
    /* storage refused: the page will wait for the button */
  }
}

/**
 * Every note no longer waiting is removed, and nothing else: when a note is written, when one is taken, and when a page
 * that writes them opens (the landing page's link box, the analysis page). So a note is gone once used or once its time
 * is up, as the Privacy Policy says, the next time this browser opens one of those pages.
 */
export function sweepNotes(store: NoteStore | null, now: number): void {
  if (!store) return;
  try {
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith(NOTE_PREFIX) && !fresh(store.getItem(key), now)) store.removeItem(key);
    }
  } catch {
    /* storage refused: nothing to sweep */
  }
}

/**
 * The analysis page: was this home's "Full analysis" clicked in this browser in the last two minutes? Yes once: the
 * note is taken, and nothing else is touched. When it cannot be taken away, the answer is no, so that it can never
 * say yes twice.
 */
export function takeFullAnalysis(store: NoteStore | null, address: string | undefined, now: number): boolean {
  if (!store || !address?.trim()) return false;
  try {
    const key = noteKey(address);
    const kept = store.getItem(key);
    if (kept === null) return false;
    store.removeItem(key);
    const taken = store.getItem(key) === null && fresh(kept, now);
    // The other notes whose time is up go too.
    sweepNotes(store, now);
    return taken;
  } catch {
    return false;
  }
}

/**
 * takeFullAnalysis, one tab at a time where the browser can see to it (navigator.locks): the two tabs of a double
 * click cannot both take the same note, however close together they open.
 */
export async function takeFullAnalysisOnce(store: NoteStore | null, address: string | undefined, now: number, locks: NoteLocks | null = browserLocks()): Promise<boolean> {
  if (!locks) return takeFullAnalysis(store, address, now);
  try {
    return await locks.request(NOTE_PREFIX, () => takeFullAnalysis(store, address, now));
  } catch {
    return false;
  }
}

/** This browser's storage, or null where there is none to be had. */
export function browserNotes(): NoteStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function browserLocks(): NoteLocks | null {
  try {
    return typeof navigator !== "undefined" && navigator.locks ? navigator.locks : null;
  } catch {
    return null;
  }
}
