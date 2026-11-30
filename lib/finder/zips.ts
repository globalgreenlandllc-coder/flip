/**
 * The ZIP codes a person typed, read one way wherever they type them (Home's "Find flips in my area" box and Find
 * deals' own field). Codes are separated by spaces, commas, semicolons or slashes, or run together as a phone's
 * number pad leaves them ("9810398117"); a ZIP+4 ("98103-1234") is its first five digits; the same code twice is one.
 *
 *   zips   the codes, the first `most` of them (the deal finder's own limit, lib/finder/start.ts MAX_ZIPS)
 *   bad    every word typed that is not a ZIP code, in the order typed: a word with no digits too ("Seattle"), so the
 *          form says so instead of searching the rest as if that were all (the re-check of 2026-11-30)
 *   more   how many more codes were typed than `most`: the form says "up to 5", it does not quietly search the first five
 */
export function typedZips(text: string, most = 5): { zips: string[]; bad: string[]; more: number } {
  const all: string[] = [];
  const bad: string[] = [];
  for (const raw of text.slice(0, 400).split(/[\s,;/|]+/)) {
    // A full stop or brackets around a word are not part of it.
    const word = raw.replace(/^[.()[\]"'“”]+|[.()[\]"'“”:]+$/g, "");
    if (!word) continue;
    const plus4 = /^(\d{5})-\d{4}$/.exec(word);
    const run = plus4 ? plus4[1] : word;
    if (!/^\d+$/.test(run) || run.length % 5 !== 0) {
      bad.push(word);
      continue;
    }
    for (let i = 0; i < run.length; i += 5) {
      const zip = run.slice(i, i + 5);
      if (!all.includes(zip)) all.push(zip);
    }
  }
  return { zips: all.slice(0, most), bad, more: Math.max(0, all.length - most) };
}
