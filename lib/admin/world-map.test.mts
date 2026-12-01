import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { boxView, clampView, fanOut, gather, naturalEarth, placesOf, placesView, sameView, tally, usBox, zoomOf, zoomView, type Shape, type View, type WorldFile } from "./world-map.ts";
import { partyOf } from "./us-politics.ts";
import type { MapPin } from "./traffic-shared.ts";

const maps = path.join(process.cwd(), "public", "maps");
const world = JSON.parse(fs.readFileSync(path.join(maps, "world-110m.json"), "utf8")) as WorldFile;
const states = (JSON.parse(fs.readFileSync(path.join(maps, "us-states.json"), "utf8")) as { states: Shape[] }).states;
const fine = (JSON.parse(fs.readFileSync(path.join(maps, "world-50m.json"), "utf8")) as { countries: Shape[] }).countries;
const project = (lon: number, lat: number) => naturalEarth(lon, lat, world.scale, world.translate);
const full: View = { x: world.view[0], y: world.view[1], w: world.view[2], h: world.view[3] };

/** Is the point inside the outline? Even-odd over every ring of the path (M … L … Z, absolute, as the files have them). */
function inside(d: string, x: number, y: number): boolean {
  let hit = false;
  for (const ring of d.split("M").filter(Boolean)) {
    const pts = ring
      .replace(/Z/g, "")
      .split("L")
      .map((xy) => xy.split(",").map(Number) as [number, number]);
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

let n = 0;
const pin = (lat: number, lng: number, over: Partial<MapPin> = {}): MapPin => ({
  visitor: `v${++n}`,
  lat,
  lng,
  stage: "browsing",
  ad: false,
  now: false,
  place: "Tacoma, WA, US",
  source: "Direct",
  country: "US",
  region: "WA",
  city: "Tacoma",
  campaign: null,
  firstAt: "2026-11-30T20:00:00.000Z",
  lastAt: "2026-11-30T20:05:00.000Z",
  pageCount: 1,
  lastPage: "Home page",
  device: "phone",
  browser: "Safari",
  ...over,
});

test("the projection is the one the map files were drawn with: towns land inside their own state and country", () => {
  const state = (code: string) => states.find((s) => s.r === code)!.d;
  const country = (code: string) => fine.find((c) => c.c === code)!.d;
  const towns: [string, number, number, string][] = [
    ["Seattle", 47.61, -122.33, "WA"],
    ["Tacoma", 47.25, -122.44, "WA"],
    ["Portland", 45.52, -122.68, "OR"],
    ["Boise", 43.62, -116.2, "ID"],
    ["Denver", 39.74, -104.99, "CO"],
    ["Austin", 30.27, -97.74, "TX"],
    ["Miami", 25.76, -80.19, "FL"],
    ["New York", 40.71, -74.01, "NY"],
    ["Honolulu", 21.31, -157.86, "HI"],
    ["Anchorage", 61.22, -149.9, "AK"],
  ];
  for (const [name, lat, lng, code] of towns) {
    const [x, y] = project(lng, lat);
    assert.ok(inside(state(code), x, y), `${name} in ${code}`);
  }
  for (const [name, lat, lng, code] of [["Vancouver", 49.28, -123.12, "CA"], ["London", 51.51, -0.13, "GB"], ["Kyiv", 50.45, 30.52, "UA"], ["Sydney", -33.87, 151.21, "AU"]] as const) {
    const [x, y] = project(lng, lat);
    assert.ok(inside(country(code), x, y), `${name} in ${code}`);
  }
  // The middle of the world is the drawing's middle, and every place a visitor can be fits in the drawing: from the
  // far north to the tip of South America (Antarctica is cut off below; the edge is rounded to whole units).
  assert.deepEqual(project(0, 0), world.translate);
  for (const [lng, lat] of [[-180, 0], [180, 0], [0, 84], [-67, -56], [180, 84], [-180, -56]]) {
    const [x, y] = project(lng, lat);
    assert.ok(x >= full.x - 1.5 && x <= full.x + full.w + 1.5 && y >= full.y - 1.5 && y <= full.y + full.h + 1.5, `${lng},${lat} → ${x},${y}`);
  }
});

test("every state of the 2024 vote has its outline on the map, and the territories are left unpainted", () => {
  const drawn = new Set(states.map((s) => s.r));
  for (const code of ["WA", "OR", "CA", "TX", "FL", "NY", "DC", "AK", "HI"]) assert.ok(drawn.has(code), code);
  assert.equal(partyOf("WA"), "D");
  assert.equal(partyOf("id"), "R");
  assert.equal(partyOf("PR"), null);
  assert.equal(partyOf(null), null);
  const painted = states.filter((s) => partyOf(s.r)).length;
  assert.equal(painted, 51);
});

test("places: visitors at one town's middle share it, newest move first; on the site now is the place's too", () => {
  const a = pin(47.25, -122.44, { lastAt: "2026-11-30T20:01:00.000Z" });
  const b = pin(47.25, -122.44, { lastAt: "2026-11-30T20:09:00.000Z", now: true });
  const c = pin(47.61, -122.33, { city: "Seattle" });
  const places = placesOf([a, b, c], project);
  assert.equal(places.length, 2);
  const tacoma = places.find((p) => p.pins.length === 2)!;
  assert.deepEqual(tacoma.pins.map((p) => p.visitor), [b.visitor, a.visitor]);
  assert.equal(tacoma.now, true);
  assert.equal(places.find((p) => p !== tacoma)!.now, false);
  assert.deepEqual([tacoma.x, tacoma.y], project(-122.44, 47.25));
});

test("bubbles: places closer than a cell gather with their visitors counted; one alone stays a pin", () => {
  const places = placesOf([pin(47.25, -122.44), pin(47.25, -122.44), pin(47.61, -122.33), pin(40.71, -74.01)], project);
  // Zoomed out (a cell of 30 px is about 30 units): Seattle and Tacoma are one bubble of 3, New York stays loose.
  const out = gather(places, 30);
  assert.equal(out.clusters.length, 1);
  assert.equal(out.clusters[0].count, 3);
  assert.deepEqual(out.loose.map((p) => p.pins[0].lat), [40.71]);
  // Far in (a cell of 0.03 units): every place is its own.
  const zoomed = gather(places, 0.03);
  assert.equal(zoomed.clusters.length, 0);
  assert.equal(zoomed.loose.length, 3);
  // By distance, not by grid squares: two places 2 units apart on either side of a multiple of the cell still gather,
  // and the same places gather the same way whatever order they come in.
  const at = (key: string, x: number): (typeof places)[number] => ({ key, x, y: 0, pins: [pin(0, 0)], now: false });
  const edge = [at("a", 29), at("b", 31)];
  assert.equal(gather(edge, 30).clusters.length, 1);
  assert.deepEqual(gather([...edge].reverse(), 30), gather(edge, 30));
  // Far enough apart, two stay two.
  assert.equal(gather([at("a", 0), at("b", 31)], 30).clusters.length, 0);
  // Measured from the bubble's middle: (0,0) and (29,0) make a bubble at (14.5,0), and a town 29 below that middle
  // joins it rather than standing on it as a pin; nothing left loose or bubbled is closer than a cell to a bubble.
  const below = { ...at("c", 14.5), y: 29 };
  const g = gather([at("a", 0), at("b", 29), below], 30);
  assert.equal(g.clusters.length, 1);
  assert.equal(g.clusters[0].count, 3);
  assert.equal(g.loose.length, 0);
  // Random towns: no loose town and no other bubble within a cell of a bubble's middle.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 300;
  for (let round = 0; round < 20; round++) {
    const towns = Array.from({ length: 40 }, (_, i) => ({ ...at(`t${round}-${i}`, rnd()), y: rnd() }));
    const out = gather(towns, 30);
    for (const c of out.clusters) {
      for (const p of out.loose) assert.ok(Math.hypot(p.x - c.x, p.y - c.y) >= 30, "a loose town on a bubble");
      for (const o of out.clusters) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.y - c.y) >= 30, "a bubble on a bubble");
    }
    assert.equal(out.clusters.reduce((a, c) => a + c.count, 0) + out.loose.length, 40);
  }
});

test("several visitors at one place stand in a ring around it, alone on the spot; more than eight in a second ring", () => {
  assert.deepEqual(fanOut(0, 1), [0, 0]);
  const three = [0, 1, 2].map((i) => fanOut(i, 3));
  assert.equal(new Set(three.map((p) => p.join())).size, 3);
  for (const [dx, dy] of three) assert.ok(Math.abs(Math.hypot(dx, dy / 0.7) - 11) < 1e-9);
  assert.ok(Math.abs(three[0][0]) < 1e-9 && three[0][1] < 0, "the first stands at the top");
  const [dx, dy] = fanOut(9, 12);
  assert.ok(Math.abs(Math.hypot(dx, dy / 0.7) - 20) < 1e-9);
});

test("counted per country and per US state; only a US state lights up", () => {
  const t = tally([pin(47.25, -122.44), pin(47.61, -122.33), pin(45.52, -122.68, { region: "OR" }), pin(49.28, -123.12, { country: "CA", region: "BC" }), pin(1, 1, { country: null, region: null })]);
  assert.deepEqual([...t.perCountry], [["US", 3], ["CA", 1]]);
  assert.deepEqual([...t.perState], [["WA", 2], ["OR", 1]]);
  assert.deepEqual([...t.lit], ["WA", "OR"]);
});

test("the view: zoom about a point keeps the point; it stays inside the world, between the whole world and 40 times in", () => {
  const z = zoomView(full, 300, 120, 0.5);
  // The point is where it was, as a share of the view.
  assert.ok(Math.abs((300 - z.x) / z.w - (300 - full.x) / full.w) < 1e-9);
  assert.equal(zoomOf(z, full), 2);
  assert.deepEqual(clampView(zoomView(full, 300, 120, 3), full), full);
  const tiny = clampView({ x: 400, y: 100, w: 1, h: 1 }, full);
  assert.equal(zoomOf(tiny, full), 40);
  const past = clampView({ x: full.x + full.w, y: full.y + full.h, w: full.w / 2, h: full.h / 2 }, full);
  assert.ok(past.x + past.w <= full.x + full.w + 1e-9 && past.y + past.h <= full.y + full.h + 1e-9);
});

test("fitting: a box with a margin in the world's proportions, never further in than asked; no places, no view", () => {
  const v = boxView(100, 100, 200, 120, full);
  assert.ok(Math.abs(v.w / v.h - full.w / full.h) < 1e-9);
  assert.ok(v.x < 100 && v.x + v.w > 200 && v.y < 100 && v.y + v.h > 120);
  const one = placesView(placesOf([pin(47.25, -122.44)], project), full, 5)!;
  assert.ok(Math.abs(zoomOf(one, full) - 5) < 1e-9);
  assert.equal(placesView([], full), null);
  assert.equal(sameView(one, { ...one, x: one.x + one.w * 0.01 }), true);
  assert.equal(sameView(one, { ...one, x: one.x + one.w * 0.2 }), false);
  // The lower 48 sit inside the drawing, Seattle inside them.
  const [x0, y0, x1, y1] = usBox(project);
  const [sx, sy] = project(-122.33, 47.61);
  assert.ok(sx > x0 && sx < x1 && sy > y0 && sy < y1);
});
