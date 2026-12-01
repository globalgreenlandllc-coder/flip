import { test } from "node:test";
import assert from "node:assert/strict";
import { SATELLITE_ZOOM, TILE_PX, coversByAddress, homePicture, satelliteSpot } from "./home-picture.ts";
import { USGS_IMAGERY } from "../map-tiles.ts";

const USGS = USGS_IMAGERY;

test("the satellite view: six tiles of the map's own imagery round the home, the home in reach of the middle of any card", () => {
  const spot = satelliteSpot(47.6062, -122.3321, USGS);
  assert.ok(spot);
  assert.equal(spot.tiles.length, 6);
  assert.equal(spot.width, 3 * TILE_PX);
  assert.equal(spot.height, 2 * TILE_PX);
  // The home's tile at zoom 18, worked out by hand from the web map's own formula.
  const n = 2 ** SATELLITE_ZOOM;
  const tx = Math.floor(((-122.3321 + 180) / 360) * n);
  const rad = (47.6062 * Math.PI) / 180;
  const ty = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  // The tile address keeps the service's own order: /tile/{z}/{y}/{x}.
  assert.ok(spot.tiles.some((t) => t.url === `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/18/${ty}/${tx}` && t.left === TILE_PX));
  assert.ok(spot.tiles.every((t) => t.url.startsWith("https://basemap.nationalmap.gov/") && !/[{}]/.test(t.url)));
  // The home has a whole tile on each side and at least half a tile above and below: a card up to 512 by 256 pixels
  // shows nothing but imagery round it.
  assert.ok(spot.x >= TILE_PX && spot.x <= 2 * TILE_PX, String(spot.x));
  assert.ok(spot.y >= TILE_PX / 2 && spot.y <= spot.height - TILE_PX / 2, String(spot.y));
  // Three columns and two rows, each tile once.
  assert.equal(new Set(spot.tiles.map((t) => `${t.left},${t.top}`)).size, 6);
});

test("a home in the lower half of its tile takes the row below; in the upper half, the row above", () => {
  const n = 2 ** SATELLITE_ZOOM;
  // The latitude at a given row fraction: invert the web map's formula.
  const latAt = (fy: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * fy) / n))) * 180) / Math.PI;
  const row = 91_000;
  const low = satelliteSpot(latAt(row + 0.8), -100, USGS)!;
  const high = satelliteSpot(latAt(row + 0.2), -100, USGS)!;
  assert.deepEqual([...new Set(low.tiles.map((t) => Number(t.url.split("/").at(-2))))], [row, row + 1]);
  assert.deepEqual([...new Set(high.tiles.map((t) => Number(t.url.split("/").at(-2))))], [row - 1, row]);
  assert.ok(Math.abs(low.y - 0.8 * TILE_PX) < 0.01 && Math.abs(high.y - 1.2 * TILE_PX) < 0.01, `${low.y} ${high.y}`);
});

test("round the date line sideways; nothing for a spot off the map or a tile address that is not https with {z} {x} {y}", () => {
  const east = satelliteSpot(10, 179.99999, USGS)!;
  const xs = east.tiles.map((t) => Number(t.url.split("/").at(-1)));
  assert.ok(xs.includes(0) && xs.includes(2 ** SATELLITE_ZOOM - 1), String(xs));
  assert.equal(satelliteSpot(Number.NaN, -122, USGS), null);
  assert.equal(satelliteSpot(89, -122, USGS), null);
  assert.equal(satelliteSpot(47, -190, USGS), null);
  assert.equal(satelliteSpot(47, -122, "http://example.test/{z}/{x}/{y}"), null);
  assert.equal(satelliteSpot(47, -122, "https://example.test/{z}/{x}"), null);
  assert.equal(satelliteSpot(47, -122, 'https://example.test/{z}/{x}/{y}"><img'), null);
});

test("a saved deal's photo goes to the same home written another way, never to another home", () => {
  const covers = new Map(
    coversByAddress([
      { title: "605 Sample Street, Fixture Falls, WA 98000", cover: "/api/v1/photo?u=new" },
      // An older deal of the same home: the newest one's photo is kept.
      { title: "605 Sample St, Fixture Falls, WA 98000", cover: "/api/v1/photo?u=old" },
      // Not an address: no home's.
      { title: "Your own numbers", cover: "/api/v1/photo?u=numbers" },
      { title: "1,800 sqft · 3 bd / 2 ba · Seattle", cover: "/api/v1/photo?u=sqft" },
      // No photo: nothing.
      { title: "7 Other Rd, Fixture Falls, WA 98000", cover: null },
    ]).map((c) => [c.key, c.url]),
  );
  assert.equal(covers.size, 1);
  const at = { lat: 47.5, lng: -122.2 };
  assert.deepEqual(homePicture({ address: "605 Sample St., Fixture Falls, WA 98000", ...at }, covers, USGS), { kind: "cover", url: "/api/v1/photo?u=new" });
  // Another number, another unit or another zip code is another home: its satellite view, or the plain panel.
  for (const other of ["6050 Sample St, Fixture Falls, WA 98000", "605 Sample St Unit 2, Fixture Falls, WA 98000", "605 Sample St, Fixture Falls, WA 98001"]) {
    assert.equal(homePicture({ address: other, ...at }, covers, USGS).kind, "satellite", other);
    assert.deepEqual(homePicture({ address: other, ...at }, covers, null), { kind: "plain" }, other);
  }
});
