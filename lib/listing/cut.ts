/**
 * A string cut to at most `most` UTF-16 code units, never through a character. JavaScript's own .slice() counts code
 * units: cut through an emoji (two units, a surrogate pair) it leaves half of it, a lone surrogate. JSON.stringify
 * writes that as "\ud83d", which Postgres's jsonb refuses ("Unicode low surrogate must follow a high surrogate"):
 * one such text in a saved deal used to fail Home's reading of every deal's scenario (the review of 2026-11-30).
 *
 * The cut is the same as .slice(0, most) wherever that does not split a pair, so nothing else changes: where the last
 * unit kept would be the first half of a pair, it goes too.
 */
export function cutText(text: string, most: number): string {
  if (!(most > 0)) return "";
  if (text.length <= most) return text;
  const last = text.charCodeAt(most - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most);
}
