/**
 * The Traffic map's arithmetic (2026-11-30, the owner: "want same map in admin like JobFlex has for traffic stats").
 * The map is JobFlex's: the world drawn from Natural Earth (countries, a finer layer once zoomed) and us-atlas (the US
 * states), stored as ready paths in public/maps and drawn as SVG by components/admin/world-map.tsx. No map service, no
 * key, nothing fetched from anyone else.
 *
 * Pure, no browser: where a place lands on the drawing, which visitors share a place, which places gather into one
 * numbered bubble at the current zoom, how visitors at one place are laid out around it, what is counted per country
 * and state, and how the view moves (zoom about a point, fit a box, stay inside the world).
 */
import type { MapPin } from "./traffic-shared";

/** A part of the drawing: x and y of its top-left corner, its width and its height, in the map files' units. */
export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A country (`c`: its ISO code) or a US state (`r`: its code), with its name and its outline as an SVG path. */
export interface Shape {
  c?: string | null;
  r?: string | null;
  n: string;
  d: string;
}

/** public/maps/world-110m.json: the projection's scale and middle, the whole drawing, the globe's outline, its grid, the countries. */
export interface WorldFile {
  scale: number;
  translate: [number, number];
  view: [number, number, number, number];
  sphere: string;
  graticule: string;
  countries: Shape[];
}

/**
 * Natural Earth 1 (Šavrič, Jenny, Patterson, Petrovič and Hurni, 2011), the projection the map files were drawn with:
 * a longitude and a latitude in degrees → a point on the drawing.
 */
export function naturalEarth(lon: number, lat: number, scale: number, translate: [number, number]): [number, number] {
  const l = (lon * Math.PI) / 180;
  const p = (lat * Math.PI) / 180;
  const p2 = p * p;
  const p4 = p2 * p2;
  const x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
  const y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
  return [translate[0] + x * scale, translate[1] - y * scale];
}

/** The lower 48 states on the drawing: what "the US" is when the map has no visitor to fit to. */
export function usBox(project: (lon: number, lat: number) => [number, number]): [number, number, number, number] {
  const [ax, ay] = project(-126, 50);
  const [bx, by] = project(-66, 24);
  return [Math.min(ax, bx), ay, Math.max(ax, bx), by];
}

/** Visitors at one spot (a town's middle). `now`: one of them is on the site now. */
export interface Place {
  key: string;
  x: number;
  y: number;
  pins: MapPin[];
  now: boolean;
}

/** Visitors at the same spot (the town's middle, to two places) share a place; inside it the newest move comes first. */
export function placesOf(pins: MapPin[], project: (lon: number, lat: number) => [number, number]): Place[] {
  const by = new Map<string, Place>();
  for (const pin of pins) {
    const key = `${pin.lat.toFixed(2)},${pin.lng.toFixed(2)}`;
    let place = by.get(key);
    if (!place) {
      const [x, y] = project(pin.lng, pin.lat);
      by.set(key, (place = { key, x, y, pins: [], now: false }));
    }
    place.pins.push(pin);
    if (pin.now) place.now = true;
  }
  const newest = (a: MapPin, b: MapPin) => b.lastAt.localeCompare(a.lastAt) || a.visitor.localeCompare(b.visitor);
  return [...by.values()].map((p) => ({ ...p, pins: p.pins.sort(newest) }));
}

/** Places too close to tell apart at this zoom, as one numbered bubble; `box` is the places' extent, to zoom to. */
export interface Cluster {
  key: string;
  x: number;
  y: number;
  count: number;
  now: boolean;
  box: [number, number, number, number];
}

/**
 * Places that would overlap gather into one bubble. Each place joins the first group whose middle is closer than
 * `cell` (the drawing's units for a fixed number of screen pixels at the current zoom), else starts one; then groups
 * whose middles are closer than `cell` are merged until none are. A group of two places or more is a bubble, a place
 * alone stays loose: so no pin stands on a bubble and no bubble on another. By distance, not by grid squares (two
 * towns a few pixels apart on either side of a square's edge would stand on each other), and in a fixed order (by the
 * places' keys), so the same places at the same zoom always gather the same way.
 */
export function gather(places: Place[], cell: number): { clusters: Cluster[]; loose: Place[] } {
  type Group = { places: Place[]; x: number; y: number };
  const middle = (g: Group) => {
    g.x = g.places.reduce((a, p) => a + p.x, 0) / g.places.length;
    g.y = g.places.reduce((a, p) => a + p.y, 0) / g.places.length;
  };
  const groups: Group[] = [];
  for (const p of [...places].sort((a, b) => a.key.localeCompare(b.key))) {
    const g = groups.find((x) => Math.hypot(x.x - p.x, x.y - p.y) < cell);
    if (g) {
      g.places.push(p);
      middle(g);
    } else groups.push({ places: [p], x: p.x, y: p.y });
  }
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (Math.hypot(groups[i].x - groups[j].x, groups[i].y - groups[j].y) >= cell) continue;
        groups[i].places.push(...groups[j].places);
        middle(groups[i]);
        groups.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  const clusters: Cluster[] = [];
  const loose: Place[] = [];
  for (const g of groups) {
    if (g.places.length === 1) {
      loose.push(g.places[0]);
      continue;
    }
    const xs = g.places.map((p) => p.x);
    const ys = g.places.map((p) => p.y);
    clusters.push({
      key: [...g.places].sort((a, b) => a.key.localeCompare(b.key))[0].key,
      x: g.x,
      y: g.y,
      count: g.places.reduce((a, p) => a + p.pins.length, 0),
      now: g.places.some((p) => p.now),
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    });
  }
  return { clusters, loose };
}

/**
 * Where the i-th of n visitors at one place stands, in screen pixels from the spot: alone on it; up to eight in a ring
 * of 11 px, starting at the top; the rest in a ring of 20 px. Flattened a little, as the pins stand on the ground.
 */
export function fanOut(i: number, n: number): [number, number] {
  if (n <= 1) return [0, 0];
  const outer = i >= 8;
  const slot = outer ? i - 8 : i;
  const count = outer ? n - 8 : Math.min(n, 8);
  const angle = -Math.PI / 2 + (slot / Math.max(1, count)) * Math.PI * 2;
  const radius = outer ? 20 : 11;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.7];
}

/** Visitors per country, per US state, and the states that have one (the ones lit red or blue). */
export function tally(pins: MapPin[]): { perCountry: Map<string, number>; perState: Map<string, number>; lit: Set<string> } {
  const perCountry = new Map<string, number>();
  const perState = new Map<string, number>();
  for (const p of pins) {
    if (p.country) perCountry.set(p.country, (perCountry.get(p.country) ?? 0) + 1);
    if (p.country === "US" && p.region) perState.set(p.region, (perState.get(p.region) ?? 0) + 1);
  }
  return { perCountry, perState, lit: new Set(perState.keys()) };
}

/** How far in a view is: the whole world is 1. */
export const zoomOf = (v: View, full: View) => full.w / v.w;

/** The furthest in the map goes: a fortieth of the world's width. */
export const MOST_ZOOM = 40;

/** A view kept inside the world: no wider than it, no narrower than a fortieth of it, the world's proportions, never past its edges. */
export function clampView(v: View, full: View): View {
  const w = Math.min(full.w, Math.max(full.w / MOST_ZOOM, v.w));
  const h = (w * full.h) / full.w;
  return { w, h, x: Math.min(full.x + full.w - w, Math.max(full.x, v.x)), y: Math.min(full.y + full.h - h, Math.max(full.y, v.y)) };
}

/** Zoomed by `factor` (under 1 is in) about the point px, py, which stays where it is on the screen. */
export function zoomView(v: View, px: number, py: number, factor: number): View {
  return { w: v.w * factor, h: v.h * factor, x: px - (px - v.x) * factor, y: py - (py - v.y) * factor };
}

/** A view that shows the box x0, y0 – x1, y1 with a margin, zoomed in at most `most` times. */
export function boxView(x0: number, y0: number, x1: number, y1: number, full: View, most = 30): View {
  const pad = 0.12;
  const w0 = (x1 - x0) * (1 + pad * 2);
  const h0 = (y1 - y0) * (1 + pad * 2);
  const w = Math.max(full.w / most, w0, (h0 * full.w) / full.h);
  const h = (w * full.h) / full.w;
  return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h };
}

/** A view that shows every place, with room for the pins, zoomed in at most `most` times. Null: no place. */
export function placesView(places: Place[], full: View, most = 30): View | null {
  if (places.length === 0) return null;
  const xs = places.map((p) => p.x);
  const ys = places.map((p) => p.y);
  return boxView(Math.min(...xs) - 20, Math.min(...ys) - 20, Math.max(...xs) + 20, Math.max(...ys) + 20, full, most);
}

/** Two views close enough to be the same picture (a fit that would barely move is not made). */
export function sameView(a: View, b: View): boolean {
  const tol = Math.max(a.w, b.w) * 0.02;
  return Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol && Math.abs(a.w - b.w) < tol;
}
