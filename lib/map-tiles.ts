/** Where a map's background comes from. Null: no background, the pins alone (the local stand, which reaches no one). */
export interface MapTiles {
  url: string;
  attribution: string;
}

/**
 * The maps' background (Find deals, the admin page). With a CARTO key (MAP_TILES_CARTO_KEY: free for commercial use
 * up to a million tiles a month, by CARTO's own terms) its Voyager map; without one, OpenStreetMap's own tiles, which
 * its policy allows for light use and may withdraw. MAP_TILES=off: none (the local stand, which reaches no one).
 */
export function mapTiles(env: Record<string, string | undefined> = process.env): MapTiles | null {
  if (env.MAP_TILES === "off") return null;
  const carto = env.MAP_TILES_CARTO_KEY?.trim();
  if (carto && /^[A-Za-z0-9._-]{8,200}$/.test(carto)) {
    return { url: `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(carto)}`, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>' };
  }
  return { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' };
}

/**
 * The Find deals map's two looks (2026-11-30, the owner: "more modern and interactive", "legit and better map"): a
 * vector map drawn by MapLibre GL in the browser, and a satellite view.
 *
 *   map        OpenFreeMap's "positron" style (openfreemap.org: free, commercial use allowed, no key, no limit on map
 *              views; OpenStreetMap data through OpenMapTiles, credited on the map by the style itself). MAP_STYLE_URL,
 *              an https address of another MapLibre style, takes its place.
 *   satellite  The USGS National Map's "Imagery Only" (USDA NAIP aerial photos, public domain, the lower 48 at about a
 *              metre), credited on the map.
 *
 * Null with MAP_TILES=off (the local stand, which reaches no one): the homes are drawn on a plain background.
 */
export interface MapLooks {
  map: string;
  satellite: { tiles: string; attribution: string };
}

export const OPENFREEMAP_POSITRON = "https://tiles.openfreemap.org/styles/positron";
export const USGS_IMAGERY = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";

export function mapLooks(env: Record<string, string | undefined> = process.env): MapLooks | null {
  if (env.MAP_TILES === "off") return null;
  const own = env.MAP_STYLE_URL?.trim();
  return {
    map: own && /^https:\/\/[^\s"'<>]{1,500}$/.test(own) ? own : OPENFREEMAP_POSITRON,
    satellite: { tiles: USGS_IMAGERY, attribution: "Imagery: USDA NAIP · <a href=\"https://www.usgs.gov/programs/national-geospatial-program/national-map\" target=\"_blank\" rel=\"noopener noreferrer\">USGS The National Map</a>" },
  };
}
