/**
 * The ZIP codes a person typed into Home's "Find flips in my area" box, read forgivingly: separated by commas, spaces
 * or anything that is not a digit, or run together as a phone's number pad leaves them ("9810398117"). Only whole
 * five-digit codes count; at most `most` are kept (the deal finder's own limit, lib/finder/start.ts MAX_ZIPS).
 * A ZIP+4 ("98103-1234") is its first five digits. `bad`: what was typed that is not a ZIP code, so the box can say so
 * instead of dropping it silently.
 */
export function typedZips(text: string, most = 5): { zips: string[]; bad: string[] } {
  const zips: string[] = [];
  const bad: string[] = [];
  for (const word of text.slice(0, 200).replace(/\b(\d{5})-\d{4}\b/g, "$1").split(/[^0-9]+/).filter(Boolean)) {
    if (word.length % 5 !== 0) {
      bad.push(word);
      continue;
    }
    for (let i = 0; i < word.length; i += 5) {
      const zip = word.slice(i, i + 5);
      if (!zips.includes(zip) && zips.length < most) zips.push(zip);
    }
  }
  return { zips, bad };
}
