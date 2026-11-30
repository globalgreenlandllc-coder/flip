/**
 * Where the i-th of n things that share one spot on a map goes, in pixels from that spot (the admin Traffic map:
 * every visitor of one city stands on the city's middle). One alone stays on the spot; up to six stand in a ring
 * around it; more go out in a sunflower's spiral, every next one at the golden angle and a little further out, so no
 * two overlap and each can be reached. A pin there is 16 pixels wide.
 */
export function spreadOffset(i: number, n: number): [number, number] {
  if (n <= 1) return [0, 0];
  if (n <= 6) {
    const r = n === 2 ? 10 : n <= 4 ? 13 : 17;
    const a = (2 * Math.PI * i) / n - Math.PI / 2;
    return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))];
  }
  const r = 12 * Math.sqrt(i + 0.6) + 10;
  const a = i * 2.39996;
  return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))];
}
