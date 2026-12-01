/**
 * The picture on a Find deals card (2026-12-01, the design's photo cards), honestly: never a made-up photo of a house,
 * never a lookup of its own. In this order:
 *
 *   cover      the listing photo of a home the person has already analysed and saved (Deal.coverUrl, through RenoFlip's
 *              photo address signed for them: lib/deal-covers.ts), the same home told by its address
 *              (lib/data/address-match.ts addressKey: "Rd." or "Road", a comma more or less, are one home).
 *   satellite  else, the aerial photo of the spot from the tiles the map's Satellite look already uses (the USGS National
 *              Map's imagery, public domain: lib/map-tiles.ts), the home in the middle and marked. It is said to be a
 *              satellite view, not a photo of the house.
 *   plain      else (no map background on this site: the local stand, which reaches no one), the quiet panel with a house.
 *
 * Pure: the page works out which, the card draws it (components/finder/home-picture.tsx).
 */
import { addressKey } from "@/lib/data/address-match";

/** The zoom the satellite view is drawn at: the highest the map's Satellite look asks for (about 0.4 m a pixel at 47°N). */
export const SATELLITE_ZOOM = 18;
export const TILE_PX = 256;

/** The tiles around a spot, three across and two down, and where the spot is on them (pixels from their top left). */
export interface SatelliteSpot {
  tiles: { url: string; left: number; top: number }[];
  width: number;
  height: number;
  x: number;
  y: number;
}

/**
 * The satellite tiles around a home, from the map's own tile address ({z}, {x} and {y} in it), so that the home can be
 * drawn in the middle of a card up to 512 pixels wide and 256 tall: three columns with the home's in the middle, and of
 * the rows the home's and the nearer of the two beside it. Null for a spot that is not on the map, or an address that is
 * not an https tile address.
 */
export function satelliteSpot(lat: number, lng: number, template: string, zoom = SATELLITE_ZOOM): SatelliteSpot | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) return null;
  if (!/^https:\/\/[^\s"'<>]+$/.test(template) || !["{z}", "{x}", "{y}"].every((p) => template.includes(p))) return null;
  const n = 2 ** zoom;
  const fx = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const tx = Math.min(n - 1, Math.floor(fx));
  const ty = Math.min(n - 1, Math.floor(fy));
  // The home's row, and the one above it when the home is in the upper half of its tile, else the one below.
  const top = Math.max(0, Math.min(n - 2, fy - ty < 0.5 ? ty - 1 : ty));
  const tiles: SatelliteSpot["tiles"] = [];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      // Round the world sideways (the date line), never past its top or bottom.
      const x = (((tx - 1 + col) % n) + n) % n;
      const y = top + row;
      tiles.push({ url: template.replaceAll("{z}", String(zoom)).replaceAll("{x}", String(x)).replaceAll("{y}", String(y)), left: col * TILE_PX, top: row * TILE_PX });
    }
  }
  return { tiles, width: 3 * TILE_PX, height: 2 * TILE_PX, x: (fx - (tx - 1)) * TILE_PX, y: (fy - top) * TILE_PX };
}

/** A saved deal's cover, by its address: what the page hands the cards. */
export interface CoverByAddress {
  key: string;
  url: string;
}

/** The covers of the person's saved deals, keyed by their addresses (the newest first: the first of two for one home wins). */
export function coversByAddress(deals: { title: string; cover: string | null | undefined }[]): CoverByAddress[] {
  const seen = new Set<string>();
  const out: CoverByAddress[] = [];
  for (const d of deals) {
    if (!d.cover || !d.title.trim()) continue;
    const key = addressKey(d.title);
    // A title that is not an address ("Your own numbers", "1,800 sqft · 3 bd") is no home's.
    if (key.startsWith("as-written ") || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, url: d.cover });
  }
  return out;
}

export type HomePicture = { kind: "cover"; url: string } | { kind: "satellite"; spot: SatelliteSpot } | { kind: "plain" };

/** Which picture a home's card shows: its saved deal's photo, else the satellite view of its spot, else the plain panel. */
export function homePicture(home: { address: string; lat: number; lng: number }, covers: ReadonlyMap<string, string>, satelliteTiles: string | null): HomePicture {
  const cover = covers.size > 0 ? covers.get(addressKey(home.address)) : undefined;
  if (cover) return { kind: "cover", url: cover };
  const spot = satelliteTiles ? satelliteSpot(home.lat, home.lng, satelliteTiles) : null;
  return spot ? { kind: "satellite", spot } : { kind: "plain" };
}
