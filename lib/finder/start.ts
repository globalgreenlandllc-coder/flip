/**
 * The zip codes a link hands to the deal finder (/app/find?zips=98103,98117: the landing page's "Find deals by ZIP
 * code" box). They only fill in the form: nothing is searched until the person runs the search, and the finder says
 * what it will use first. Whatever is not a five-digit zip code is left out, and at most five are kept (the finder's
 * own limit), so a link cannot put anything else in the field.
 */
export const MAX_ZIPS = 5;

export function zipsFromParams(params: Record<string, string | string[] | undefined>): string {
  const given = Array.isArray(params.zips) ? params.zips[0] : params.zips;
  if (typeof given !== "string" || given.length > 200) return "";
  const zips: string[] = [];
  for (const word of given.split(/[\s,;]+/)) {
    if (/^\d{5}$/.test(word) && !zips.includes(word)) zips.push(word);
    if (zips.length === MAX_ZIPS) break;
  }
  return zips.join(", ");
}
