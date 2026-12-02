/**
 * A list of amounts shown in whole dollars so that the lines add up to the total as it is shown (the public sample
 * page's cost table, 2026-12-02): each line is rounded down, and the dollars left over go, one each, to the lines that
 * were cut the most. No line moves by a whole dollar or more, and the column's sum is the rounded total, so a reader who
 * adds the column gets the figure under it.
 */
export function wholeLines(amounts: number[]): number[] {
  const total = Math.round(amounts.reduce((a, b) => a + b, 0));
  const floors = amounts.map((a) => Math.floor(a));
  let left = total - floors.reduce((a, b) => a + b, 0);
  const order = amounts.map((a, i) => ({ i, cut: a - Math.floor(a) })).sort((a, b) => b.cut - a.cut || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return floors;
}
