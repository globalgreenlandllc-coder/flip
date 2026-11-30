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

/** Something with a place on the map and that place's name. */
export interface Placed {
  lat: number;
  lng: number;
  place: string;
}

/**
 * The pins that stand on one spot, as groups: a city's visitors share the city's middle (each moved a hair by the
 * server, lib/admin/traffic.ts mapPins: up to 0.015°), and two places with different names can share a middle too.
 * So the groups go by where the pins are, not by what the place is called: a pin joins the first group whose first
 * pin is within `within` degrees of it each way, and otherwise starts one. At the zoom a country is seen at, anything
 * that close is the same few pixels.
 *
 * A group's key is its first pin's place and rounded position: the same from one refresh to the next while that pin
 * stays, so a group that was opened stays open.
 */
export function placeGroups<T extends Placed>(pins: T[], within = 0.05): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const pin of pins) {
    let home: string | null = null;
    for (const [key, members] of out) {
      const first = members[0];
      if (Math.abs(first.lat - pin.lat) <= within && Math.abs(first.lng - pin.lng) <= within) {
        home = key;
        break;
      }
    }
    if (home === null) {
      const base = `${pin.place} @ ${pin.lat.toFixed(1)},${pin.lng.toFixed(1)}`;
      home = base;
      for (let n = 2; out.has(home); n++) home = `${base} #${n}`;
      out.set(home, []);
    }
    out.get(home)!.push(pin);
  }
  return out;
}

/** What a group of pins is called: its place, or "around" its first pin's place when its pins name more than one. */
export function groupWords(members: Placed[]): string {
  const first = members[0]?.place ?? "";
  return members.every((m) => m.place === first) ? `in ${first}` : `around ${first}`;
}
