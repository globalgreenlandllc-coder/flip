import { test } from "node:test";
import assert from "node:assert/strict";
import { priceTag } from "./price-tag.ts";
import { OPENFREEMAP_POSITRON, USGS_IMAGERY, mapLooks } from "../map-tiles.ts";

test("a home's price tag on the map: thousands as K, millions as M with at most two decimals", () => {
  assert.equal(priceTag(845_000), "$845K");
  assert.equal(priceTag(649_950), "$650K");
  assert.equal(priceTag(1_279_278), "$1.28M");
  assert.equal(priceTag(2_000_000), "$2M");
  assert.equal(priceTag(1_500_000), "$1.5M");
  assert.equal(priceTag(999_499), "$999K");
  assert.equal(priceTag(999_500), "$1M");
  assert.equal(priceTag(950), "$950");
  assert.equal(priceTag(0), "$0");
  assert.equal(priceTag(Number.NaN), "$0");
});

test("the Find deals map's looks: OpenFreeMap's light style and USGS aerial photos; none on the stand; another style only over https", () => {
  const looks = mapLooks({});
  assert.equal(looks?.map, OPENFREEMAP_POSITRON);
  assert.equal(looks?.satellite.tiles, USGS_IMAGERY);
  assert.match(looks?.satellite.attribution ?? "", /USGS/);
  assert.equal(mapLooks({ MAP_TILES: "off" }), null);
  assert.equal(mapLooks({ MAP_STYLE_URL: "https://example.com/styles/light.json?key=abc" })?.map, "https://example.com/styles/light.json?key=abc");
  // Not https, or not an address: the default stays.
  assert.equal(mapLooks({ MAP_STYLE_URL: "http://example.com/style.json" })?.map, OPENFREEMAP_POSITRON);
  assert.equal(mapLooks({ MAP_STYLE_URL: 'https://example.com/"><script>' })?.map, OPENFREEMAP_POSITRON);
  assert.equal(mapLooks({ MAP_STYLE_URL: "   " })?.map, OPENFREEMAP_POSITRON);
});
