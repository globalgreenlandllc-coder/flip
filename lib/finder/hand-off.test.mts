import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTE_MS, NOTE_PREFIX, SIGN_UP_NOTE_MS, sweepNotes, noteFullAnalysis, takeFullAnalysis, takeFullAnalysisOnce, type NoteLocks, type NoteStore } from "./hand-off.ts";

/** A browser's storage, in memory, with whatever else a page keeps there. */
function memory(): NoteStore & { map: Map<string, string> } {
  const map = new Map<string, string>([["theme", "dark"]]);
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}
const notes = (s: { map: Map<string, string> }) => [...s.map.keys()].filter((k) => k.startsWith(NOTE_PREFIX));

const HOME = "608 Sample St, Fixture Falls, WA 98000";
const NEXT_DOOR = "610 Sample St, Fixture Falls, WA 98000";
const T = 1_790_000_000_000;

test("Full analysis: the click's note starts that home's analysis once, in the first tab to take it", () => {
  const s = memory();
  noteFullAnalysis(s, HOME, T);
  assert.equal(takeFullAnalysis(s, HOME, T + 1_500), true);
  // Taken: a reload, Back, or the second tab of a double click finds none, and the page waits for the button.
  assert.equal(takeFullAnalysis(s, HOME, T + 1_600), false);
  assert.deepEqual([notes(s), s.map.get("theme")], [[], "dark"], "nothing is left behind, and nothing else is touched");
  // Clicked again later: one more run, as asked.
  noteFullAnalysis(s, HOME, T + 60_000);
  assert.equal(takeFullAnalysis(s, HOME, T + 61_000), true);
});

test("Full analysis: no click in this browser, no start", () => {
  const s = memory();
  // A link opened from anywhere else (an e-mail, another site, a bookmark): no note.
  assert.equal(takeFullAnalysis(s, HOME, T), false);
  // Another home's note is not this home's, and is left for its own tab.
  noteFullAnalysis(s, NEXT_DOOR, T);
  assert.equal(takeFullAnalysis(s, HOME, T + 1_000), false);
  assert.equal(takeFullAnalysis(s, NEXT_DOOR, T + 1_000), true);
  // Two minutes on, a note is no note; and it is not kept.
  noteFullAnalysis(s, HOME, T);
  assert.deepEqual([takeFullAnalysis(s, HOME, T + NOTE_MS), notes(s)], [false, []]);
  // A note from the future (a clock put back) is no note.
  noteFullAnalysis(s, HOME, T + 5_000);
  assert.equal(takeFullAnalysis(s, HOME, T), false);
  // Old notes are cleared when a new one is written.
  noteFullAnalysis(s, NEXT_DOOR, T);
  noteFullAnalysis(s, HOME, T + NOTE_MS + 1);
  assert.deepEqual(notes(s), [`${NOTE_PREFIX}${HOME.toLowerCase()}`]);
});

test("Full analysis: homes clicked together each start once, and taking one never brings back another", () => {
  const s = memory();
  noteFullAnalysis(s, HOME, T);
  noteFullAnalysis(s, NEXT_DOOR, T + 300);
  // Two tabs take their notes in turn; a third look at the first home finds it gone.
  assert.deepEqual([takeFullAnalysis(s, NEXT_DOOR, T + 900), takeFullAnalysis(s, HOME, T + 1_200), takeFullAnalysis(s, NEXT_DOOR, T + 1_300), takeFullAnalysis(s, HOME, T + 1_300)], [true, true, false, false]);
});

test("Full analysis: the same home, however its address is spaced or capitalised, or cut where the page cuts it", () => {
  const s = memory();
  noteFullAnalysis(s, "  608  Sample St,\nFixture Falls, WA 98000 ", T);
  assert.equal(takeFullAnalysis(s, "608 sample st, fixture falls, wa 98000", T + 1_000), true);
  const long = `608 Sample St, ${"Fixture ".repeat(30)}Falls, WA 98000`;
  noteFullAnalysis(s, long, T);
  assert.equal(takeFullAnalysis(s, long.slice(0, 160), T + 1_000), true);
});

test("Full analysis: storage that is missing, refuses, or holds anything else never starts a run, and never throws", () => {
  assert.equal(takeFullAnalysis(null, HOME, T), false);
  noteFullAnalysis(null, HOME, T);
  const blocked = () => {
    throw new Error("blocked");
  };
  const refusing: NoteStore = { getItem: blocked, setItem: blocked, removeItem: blocked, key: blocked, length: 0 };
  noteFullAnalysis(refusing, HOME, T);
  assert.equal(takeFullAnalysis(refusing, HOME, T), false);
  // It can be read but not changed: the note cannot be taken away, so it is not acted on.
  const s = memory();
  noteFullAnalysis(s, HOME, T);
  assert.equal(takeFullAnalysis({ ...s, getItem: s.getItem, setItem: blocked, removeItem: blocked, key: s.key, length: s.length }, HOME, T + 1_000), false);
  // Or the store ignores the removal: no.
  assert.equal(takeFullAnalysis({ ...s, getItem: s.getItem, setItem: s.setItem, removeItem: () => {}, key: s.key, length: s.length }, HOME, T + 1_000), false);
  for (const kept of ["not a time", "", "-5", "1e12", String(T) + ".5", "99999999999999999999"]) {
    const odd = memory();
    odd.map.set(`${NOTE_PREFIX}${HOME.toLowerCase()}`, kept);
    assert.equal(takeFullAnalysis(odd, HOME, T + 1_000), false, kept);
  }
  // A blank address is no home.
  const blank = memory();
  noteFullAnalysis(blank, "  ", T);
  assert.deepEqual([notes(blank), takeFullAnalysis(blank, "", T), takeFullAnalysis(blank, undefined, T)], [[], false, false]);
});

test("Full analysis: tabs take notes one at a time where the browser can see to it, and without it as before", async () => {
  // A lock manager that runs one callback at a time, the way navigator.locks does for one name.
  const order: string[] = [];
  let queue = Promise.resolve();
  const locks: NoteLocks = {
    request: ((name: string, callback: () => unknown) => {
      const run = queue.then(() => {
        order.push(name);
        return callback();
      });
      queue = run.then(() => undefined, () => undefined);
      return run;
    }) as NoteLocks["request"],
  };
  const s = memory();
  noteFullAnalysis(s, HOME, T);
  // The two tabs of a double click ask at once: one of them gets the note.
  const both = await Promise.all([takeFullAnalysisOnce(s, HOME, T + 1_000, locks), takeFullAnalysisOnce(s, HOME, T + 1_000, locks)]);
  assert.deepEqual([both.filter(Boolean).length, order], [1, [NOTE_PREFIX, NOTE_PREFIX]]);
  // No lock manager: the note is taken without one.
  noteFullAnalysis(s, HOME, T);
  assert.equal(await takeFullAnalysisOnce(s, HOME, T + 1_000, null), true);
  // A lock manager that fails: no.
  noteFullAnalysis(s, HOME, T);
  const failing: NoteLocks = { request: (async () => { throw new Error("no locks here"); }) as NoteLocks["request"] };
  assert.equal(await takeFullAnalysisOnce(s, HOME, T + 1_000, failing), false);
});

test("two long links that share their first 160 characters are two notes; the same long link is one, taken once", () => {
  const store = memory();
  const base = `https://www.listing.invalid/homedetails/${"a-very-long-street-name-".repeat(8)}Seattle-WA-98103/`;
  assert.ok(base.length > 160);
  const one = `${base}11111_zpid/?utm_source=share`;
  const other = `${base}22222_zpid/?utm_source=share`;
  noteFullAnalysis(store, one, 1_000);
  // The other link's page finds no note of its own: the first link's click is not its click.
  assert.equal(takeFullAnalysis(store, other, 2_000), false);
  assert.equal(takeFullAnalysis(store, one, 2_000), true);
  assert.equal(takeFullAnalysis(store, one, 2_500), false);
  // Spaces around it do not matter, as before.
  noteFullAnalysis(store, `  ${one} `, 3_000);
  assert.equal(takeFullAnalysis(store, one, 3_500), true);
  // An address is still cut where the analysis page cuts it: the long form and its first 160 characters are one home.
  const address = `${"1 Long Name Of A Street ".repeat(10)}, Seattle, WA 98103`;
  noteFullAnalysis(store, address, 4_000);
  assert.equal(takeFullAnalysis(store, address.slice(0, 160), 4_500), true);
});

test("the landing page's box: a note that waits while the person signs up, then starts the analysis once", () => {
  const s = memory();
  const LINK = "https://www.zillow.com/homedetails/12-Hero-Ln-Tacoma-WA-98402/1_zpid/";
  noteFullAnalysis(s, LINK, T, SIGN_UP_NOTE_MS);
  // Twenty-five minutes of signing up (an email code) later, the analysis page takes it, once.
  assert.equal(takeFullAnalysis(s, LINK, T + 25 * 60_000), true);
  assert.equal(takeFullAnalysis(s, LINK, T + 25 * 60_000 + 1), false, "a reload, Back or a second tab finds none");
  // Past its half hour it is no note, and a note may not ask to wait longer than that.
  noteFullAnalysis(s, LINK, T, SIGN_UP_NOTE_MS);
  assert.equal(takeFullAnalysis(s, LINK, T + SIGN_UP_NOTE_MS), false);
  noteFullAnalysis(s, LINK, T, 10 * SIGN_UP_NOTE_MS);
  assert.equal(takeFullAnalysis(s, LINK, T + SIGN_UP_NOTE_MS + 1), false);
  // A long note does not keep the two-minute ones alive past their time, and they do not cut it short.
  noteFullAnalysis(s, HOME, T);
  noteFullAnalysis(s, LINK, T + NOTE_MS + 1, SIGN_UP_NOTE_MS);
  assert.deepEqual(notes(s).length, 1);
  assert.equal(takeFullAnalysis(s, LINK, T + NOTE_MS + 20 * 60_000), true);
  // A two-minute note written the old way still reads as one.
  s.map.set(`${NOTE_PREFIX}${HOME.toLowerCase()}`, String(T));
  assert.equal(takeFullAnalysis(s, HOME, T + NOTE_MS - 1), true);
  // A value that is not a note's is no note.
  s.map.set(`${NOTE_PREFIX}${HOME.toLowerCase()}`, `${T}:x`);
  assert.equal(takeFullAnalysis(s, HOME, T + 1), false);
});

test("notes whose time is up are removed when notes are read, not only when one is written", () => {
  const s = memory();
  const LINK = "https://www.zillow.com/homedetails/9-Old-Ln-Tacoma-WA-98402/9_zpid/";
  noteFullAnalysis(s, LINK, T, SIGN_UP_NOTE_MS);
  noteFullAnalysis(s, HOME, T);
  // A page that opens sweeps: the two-minute note is gone, the half-hour one stays, and nothing else is touched.
  sweepNotes(s, T + NOTE_MS + 1);
  assert.deepEqual([notes(s).length, s.map.get("theme")], [1, "dark"]);
  // Past its half hour, the landing page's note goes too.
  sweepNotes(s, T + SIGN_UP_NOTE_MS);
  assert.deepEqual(notes(s), []);
  // Taking one note sweeps the others whose time is up.
  noteFullAnalysis(s, NEXT_DOOR, T);
  noteFullAnalysis(s, HOME, T + NOTE_MS + 5, SIGN_UP_NOTE_MS);
  s.map.set(`${NOTE_PREFIX}${NEXT_DOOR.toLowerCase()}`, String(T));
  assert.equal(takeFullAnalysis(s, HOME, T + NOTE_MS + 10), true);
  assert.deepEqual([notes(s), s.map.get("theme")], [[], "dark"]);
  sweepNotes(null, T);
});
