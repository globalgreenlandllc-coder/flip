/**
 * The ZIP codes a person typed, read one way wherever they type them (Home's "Find flips in my area" box and Find
 * deals' own field): separated by commas, spaces or anything that is not a digit, or run together as a phone's number
 * pad leaves them ("9810398117"). Only whole five-digit codes count; a ZIP+4 ("98103-1234") is its first five digits;
 * the same code twice is one.
 *
 *   zips   the codes, the first `most` of them (the deal finder's own limit, lib/finder/start.ts MAX_ZIPS)
 *   bad    what was typed that is not a ZIP code, so the form can say so instead of dropping it silently
 *   more   how many more codes were typed than `most`: the form says "up to 5", it does not quietly search the first five
 */
export function typedZips(text: string, most = 5): { zips: string[]; bad: string[]; more: number } {
  const all: string[] = [];
  const bad: string[] = [];
  for (const word of text.slice(0, 400).replace(/\b(\d{5})-\d{4}\b/g, "$1").split(/[^0-9]+/).filter(Boolean)) {
    if (word.length % 5 !== 0) {
      bad.push(word);
      continue;
    }
    for (let i = 0; i < word.length; i += 5) {
      const zip = word.slice(i, i + 5);
      if (!all.includes(zip)) all.push(zip);
    }
  }
  return { zips: all.slice(0, most), bad, more: Math.max(0, all.length - most) };
}
