"use client";

/**
 * THE FIND DEALS MAP (2026-11-30, the owner: "this map, I don't like it … use any free accessible real estate maps …
 * legit and better … more modern and interactive"). A vector map drawn by MapLibre GL in the browser, on OpenFreeMap's
 * light "positron" style (free, commercial use allowed, no key), with a satellite look of USGS aerial photos (public
 * domain): lib/map-tiles.ts mapLooks.
 *
 *   the opportunities  hot homes, and the ones to check the comps of, stand on it as price tags, as on a real-estate
 *                      site: hot ones orange, the others amber with a broken edge (app/globals.css .rf-tag). They are
 *                      buttons: Tab reaches them, hot ones first, and Enter opens the card.
 *   every other home   a dot the map draws itself (a GeoJSON layer: hundreds stay smooth, on a phone too), coloured by
 *                      its heat, its price shown when pointed at. The list under the map reaches them by keyboard.
 *   the card           one at a time, made when it opens: pressing a tag or a dot, or a row of the list, opens it above
 *                      the home (the map moves the home below its middle so the card shows whole). New figures (a
 *                      closer look, another target) close it.
 *
 * The homes are laid as soon as the map exists, not when its background has loaded: with the background's service
 * down, they stand on a plain background and the page says so. The page scrolls over the map: ⌘ or Ctrl and the wheel,
 * or two fingers, move it. The + and −, the compass, full screen, the Map / Satellite switch and the scale (miles, on a
 * wide map) are its own controls. With no map looks (the local stand) the homes are on a plain background.
 */
import { listedBy, phoneWords, telHref } from "@/lib/listing/contact";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, IControl, Map as MapLibreMap, MapLayerMouseEvent, Marker, Popup, StyleSpecification } from "maplibre-gl";
import type { Heat } from "@/lib/engine/heat";
import type { RepairLevel } from "@/lib/engine/screen";
import type { MapLooks } from "@/lib/map-tiles";
import { browserNotes, noteFullAnalysis } from "@/lib/finder/hand-off";
import { priceTag } from "@/lib/finder/price-tag";
import { analyzeHref, money, zillowHref, HEAT_WORDS, type MapHome } from "./shared";
import { wholeOffer, type Standing } from "@/lib/engine/deal-line";

export type { MapLooks };

type Look = "map" | "satellite";

const HEATS: Heat[] = ["hot", "check", "warm", "cold", "unknown"];
const heatOf = (h: MapHome): Heat => (HEATS.includes(h.heat) ? h.heat : "unknown");
/** The homes that stand as price tags, in the order Tab reaches them; every other home is a dot. */
const TAGGED: Heat[] = ["hot", "check"];

/** A plain background: the local stand, or a background whose service did not answer. */
const PLAIN: StyleSpecification = { version: 8, sources: {}, layers: [{ id: "plain", type: "background", paint: { "background-color": "#eef0ea" } }] };

/** The satellite look as a MapLibre style. */
const satelliteStyle = (tiles: string, attribution: string): StyleSpecification => ({
  version: 8,
  sources: { imagery: { type: "raster", tiles: [tiles], tileSize: 256, maxzoom: 18, attribution } },
  layers: [{ id: "imagery", type: "raster", source: "imagery" }],
});

/** What a pin's popup says of the profit at the asking price, and its colour: the one rule's words, for a first look. */
const POPUP_WORDS: Record<Standing, string> = {
  makes: "Your target is reached",
  comps: "Your target is reached at the low end of what similar homes sold for: the sales are few or far apart, so check them",
  check: "Your target is reached, but check first",
  downside: "Your target is reached, but not on the downside (value 10% lower, repair 20% higher)",
  short: "Some profit, short of your target",
  none: "No profit at the asking price",
  loss: "No profit at the asking price",
};
const POPUP_TONE: Record<Standing, string> = { makes: "font-medium text-good", comps: "font-medium text-thin", check: "font-medium text-thin", downside: "font-medium text-thin", short: "text-thin", none: "text-bad", loss: "text-bad" };

/** The popup of a pin, built as elements: every word in it came from a listing record and is set as text, never as markup. */
function popupContent(home: MapHome, repair?: RepairLevel): HTMLElement {
  const box = document.createElement("div");
  box.className = "space-y-1 text-[13px]";
  box.setAttribute("data-deal-popup", home.id);
  const line = (text: string, cls = "") => {
    const el = document.createElement("div");
    el.textContent = text;
    if (cls) el.className = cls;
    box.appendChild(el);
  };
  line(home.address, "font-semibold");
  line(`Asking ${money(home.price)}${home.listingType && home.listingType !== "Standard" ? ` · ${home.listingType}` : ""}`);
  if (home.value) line(`Similar homes sold for ${money(home.value.point)} (${home.value.sales} sale${home.value.sales === 1 ? "" : "s"}, ${home.value.confidence} confidence${home.value.careful && typeof home.value.low === "number" ? `; worked from the low end, ${money(home.value.low)}` : ""})`);
  // Its target is reached only on weak comparable sales: never hot, as a result is never a GO on them (lib/engine/heat.ts).
  if (home.heat === "check") line(`Check the comps: ${home.weak?.length ? home.weak.join(", ") : "the comparable sales are weak"}.`, "font-medium text-thin");
  // Where it stands, by the one rule (components/finder/finder.tsx gives it): green only where the target is reached
  // and the downside still leaves a profit. The pin keeps its heat colour.
  if (home.profit !== null && home.standing) line(`${POPUP_WORDS[home.standing]}: ${money(home.profit)} left at asking`, POPUP_TONE[home.standing]);
  else line(home.why ?? "Cannot be valued.", "text-ink-500");
  if (home.maxOffer !== null) line(`Most you could pay for your target, on that value: ${home.maxOffer < 0 ? "none" : money(wholeOffer(home.maxOffer))}`);
  // Where to open, and why (lib/engine/offer-advice.ts): each signal with its own figures, a rule of thumb.
  if (home.offer) {
    const o = home.offer;
    const under = Math.round(o.under * 100);
    const marketUnder = Math.round((1 - o.marketOpen / home.price) * 100);
    if (o.beyond) line(`Your target needs ${under}% off: no realistic offer reaches it. The signals support about ${money(o.marketOpen)} (${marketUnder}% under asking):`, "pt-1 font-semibold text-bad");
    else if (o.longShot) line(`Your target needs ${money(o.open)} or less (${under}% under asking): a long shot. The signals support about ${money(o.marketOpen)} (${marketUnder}% under asking):`, "pt-1 font-semibold text-thin");
    else line(`Open at ${money(o.open)}${under > 0 ? ` (${under}% under asking)` : ""}, because:`, "pt-1 font-semibold text-ink-950");
    const list = document.createElement("ul");
    list.className = "list-disc space-y-0.5 pl-4 text-[12px] text-ink-700";
    list.setAttribute("data-deal-popup-why", "");
    // On a long shot the person's own target is the heading already: the list is what the signals say.
    for (const r of o.longShot || o.beyond ? o.reasons.filter((x) => x.code !== "target") : o.reasons) {
      const li = document.createElement("li");
      li.textContent = `${r.words}.`;
      li.setAttribute("data-reason", r.code);
      list.appendChild(li);
    }
    box.appendChild(list);
    if (o.unknown.length) line(`Not known for this home: ${o.unknown.join("; ")}.`, "text-[11px] text-ink-500");
  }
  line(`A first look: the value, the profit and the most to pay are estimates (est.) from real sold prices; the repair is your guess, no photos read. A full analysis may come out lower once its renovation plan is priced.${home.offer ? " Where to open is a rule of thumb from the signals above, not a promise: the seller decides." : ""}`, "text-[11px] text-ink-500");
  // Who listed it, to call about an offer (lib/listing/contact.ts): the phone a link a phone dials. Text only, never markup.
  const said = listedBy(home.agent, home.office);
  if (said) {
    const who = document.createElement("div");
    who.setAttribute("data-deal-popup-listed-by", "");
    who.appendChild(document.createTextNode("Listed by "));
    // The name isolated from the numbers beside it (a name written right to left never turns them around).
    const name = document.createElement("bdi");
    name.textContent = said.who;
    who.appendChild(name);
    const whose = (of: "agent" | "office") => (of === "office" && said.agentNamed ? "office " : "");
    const parts: [string, string, string][] = [];
    if (said.phone) parts.push([telHref(said.phone.number), phoneWords(said.phone.number), whose(said.phone.of)]);
    if (said.email) parts.push([`mailto:${said.email.address}`, said.email.address, whose(said.email.of)]);
    for (const [href, text, label] of parts) {
      who.appendChild(document.createTextNode(` · ${label}`));
      const a = document.createElement("a");
      a.href = href;
      a.textContent = text;
      a.dir = "ltr";
      a.className = "underline";
      who.appendChild(a);
    }
    box.appendChild(who);
  }
  const links = document.createElement("div");
  links.className = "flex gap-3 pt-1";
  // Both in a new tab: the search stays where it is. Full analysis's click leaves the note that starts the analysis
  // there (lib/finder/hand-off.ts).
  for (const [href, text, rel, full] of [[zillowHref(home.address), "See on Zillow", "noreferrer noopener", false], [analyzeHref(home, repair, home.market, home.target), "Full analysis", "noopener", true]] as const) {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = text;
    a.className = "font-medium underline";
    a.target = "_blank";
    a.rel = rel;
    if (full) {
      const note = () => noteFullAnalysis(browserNotes(), home.address, Date.now());
      a.addEventListener("click", note);
      // The middle button opens a tab too; a right click (which some browsers also report here) leaves no note.
      a.addEventListener("auxclick", (e) => {
        if (e.button === 1) note();
      });
    }
    links.appendChild(a);
  }
  box.appendChild(links);
  return box;
}

// ——— The dots: every home that is not a price tag, drawn by the map itself ———

const DOTS = "rf-homes";

function dotData(homes: MapHome[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: homes
      .filter((h) => !TAGGED.includes(heatOf(h)))
      .map((h) => ({ type: "Feature", geometry: { type: "Point", coordinates: [h.lng, h.lat] }, properties: { id: h.id, heat: heatOf(h), tag: priceTag(h.price) } })),
  };
}

/** The dots' source and layers, on a style that has just loaded (a style change takes them away). */
function addDots(m: MapLibreMap, homes: MapHome[], selected: string | null) {
  if (!m.getSource(DOTS)) m.addSource(DOTS, { type: "geojson", data: dotData(homes) });
  if (!m.getLayer("rf-dots"))
    m.addLayer({
      id: "rf-dots",
      type: "circle",
      source: DOTS,
      paint: {
        "circle-radius": ["match", ["get", "heat"], "warm", 7, 6],
        "circle-color": ["match", ["get", "heat"], "warm", "#fde7c0", "cold", "#94a3b8", "#ffffff"],
        "circle-stroke-color": ["match", ["get", "heat"], "warm", "#f59e0b", "cold", "#ffffff", "#94a3b8"],
        "circle-stroke-width": 2,
      },
    });
  if (!m.getLayer("rf-dot-chosen"))
    m.addLayer({ id: "rf-dot-chosen", type: "circle", source: DOTS, filter: ["==", ["get", "id"], selected ?? ""], paint: { "circle-radius": 9, "circle-opacity": 0, "circle-stroke-color": "#101820", "circle-stroke-width": 3 } });
}

/** The chosen home goes below the middle of the map, so its card opens above it with room to show whole. */
const easeToHome = (m: MapLibreMap, home: MapHome) => m.easeTo({ center: [home.lng, home.lat], offset: [0, Math.round(m.getContainer().clientHeight * 0.36)], duration: 400 });

/** The Map / Satellite switch, as one of the map's own controls: it stays on the map in full screen. */
class LookControl implements IControl {
  private box: HTMLDivElement | null = null;
  private readonly onPick: (look: Look) => void;
  constructor(onPick: (look: Look) => void) {
    this.onPick = onPick;
  }
  onAdd(): HTMLElement {
    const box = document.createElement("div");
    box.className = "maplibregl-ctrl rf-look";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "How the map looks");
    box.setAttribute("data-deal-map-look", "");
    for (const [look, words] of [["map", "Map"], ["satellite", "Satellite"]] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = words;
      b.setAttribute("data-look", look);
      b.addEventListener("click", () => this.onPick(look));
      box.appendChild(b);
    }
    this.box = box;
    return box;
  }
  onRemove() {
    this.box?.remove();
    this.box = null;
  }
  show(look: Look) {
    this.box?.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.getAttribute("data-look") === look ? "true" : "false"));
  }
}

export function DealMap({
  homes,
  selected,
  pick = 0,
  onSelect,
  looks,
  repair,
  className = "h-[460px]",
  onReady,
}: {
  homes: MapHome[];
  selected: string | null;
  /** Counted up each time a home is chosen in the list (the same one again too): the map goes to it and opens its card. */
  pick?: number;
  onSelect: (id: string) => void;
  looks: MapLooks | null;
  /** The search's repair, sent with "Full analysis". */
  repair?: RepairLevel;
  /** The map's height (Find deals: beside the cards, it fills the window's height). */
  className?: string;
  /** Called once the map is made: a home chosen before it was (a phone's "On the map") can be opened then. */
  onReady?: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const card = useRef<Popup | null>(null);
  const control = useRef<LookControl | null>(null);
  const lib = useRef<typeof import("maplibre-gl") | null>(null);
  /** Opens a home's card from a press on the map, a tag or the list (set when a map is made). */
  const chooser = useRef<((id: string, keyboard: boolean, from?: HTMLElement | null) => void) | null>(null);
  /** Puts a look on the map (set when a map is made). */
  const looker = useRef<((look: Look) => void) | null>(null);
  const tags = useRef(new Map<string, { marker: Marker; tag: HTMLButtonElement }>());
  const latest = useRef({ homes, selected, repair, onSelect, onReady, look: "map" as Look });
  const applied = useRef<Look | null>(null);
  const picked = useRef(pick);
  /** Counted up each time a map is made: what lays the homes on it. */
  const [made, setMade] = useState(0);
  const [look, setLook] = useState<Look>("map");
  const [failed, setFailed] = useState(false);
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    latest.current = { homes, selected, repair, onSelect, onReady, look };
  }, [homes, selected, repair, onSelect, onReady, look]);

  // The looks by what they are, not by the object: a page rendered again hands over an equal one of a new identity.
  const styleUrl = looks?.map ?? null;
  const satTiles = looks?.satellite.tiles ?? null;
  const satCredit = looks?.satellite.attribution ?? "";

  // The map itself. MapLibre draws with WebGL in the browser, so it is loaded there only, with its worker served from
  // this site (scripts/maplibre-worker.mjs).
  useEffect(() => {
    let gone = false;
    const laid = tags.current;
    void import("maplibre-gl")
      .then((L) => {
        if (gone || !el.current || map.current) return;
        L.setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${L.getVersion()}`);
        lib.current = L;
        const startLook = latest.current.look;
        const m = new L.Map({
          container: el.current,
          style: styleUrl ? (startLook === "satellite" && satTiles ? satelliteStyle(satTiles, satCredit) : styleUrl) : PLAIN,
          center: [-122.3, 47.45],
          zoom: 8,
          cooperativeGestures: true,
          attributionControl: { compact: true },
          maxPitch: 60,
        });
        applied.current = startLook;
        m.addControl(new L.NavigationControl({ visualizePitch: true }), "top-right");
        m.addControl(new L.FullscreenControl(), "top-right");
        // The Map / Satellite switch; pressing the look already chosen tries it again (after a plain background).
        if (styleUrl) {
          const c = new LookControl((l) => {
            setLook(l);
            looker.current?.(l);
          });
          m.addControl(c, "top-left");
          c.show(startLook);
          control.current = c;
        }
        // The scale on a wide map only: on a phone the credit line stands over it.
        if (el.current.clientWidth >= 640) m.addControl(new L.ScaleControl({ unit: "imperial" }), "bottom-left");
        // The card closes on a press of the map that is not on a home (its own "close on click" would shut a card a
        // press on a dot has just opened: the map runs the dot's handler first).
        const theCard = new L.Popup({ offset: 12, maxWidth: "300px", closeButton: true, closeOnClick: false, focusAfterOpen: false, className: "rf-card" });
        card.current = theCard;
        const hover = new L.Popup({ offset: 10, closeButton: false, closeOnClick: false, className: "rf-hover" });
        /** The tag a card was opened from with the keyboard: the focus goes back to it when the card closes. */
        let returnTo: HTMLElement | null = null;
        theCard.on("close", () => {
          const t = returnTo;
          returnTo = null;
          const active = document.activeElement;
          if (t?.isConnected && (!active || active === document.body)) t.focus({ preventScroll: true });
        });

        // The dots, on every style that loads (a style change takes them away). A background that cannot be had before
        // its style has loaded: a plain one, and the page says so (the homes are laid already); choosing a look again
        // tries it again. A worker that cannot be loaded draws no dots: the page says the map could not be drawn.
        let styled = false;
        let fell = false;
        let onPlain = false;
        const applyLook = (l: Look) => {
          if (!styleUrl || (applied.current === l && !onPlain)) return;
          applied.current = l;
          styled = false;
          fell = false;
          onPlain = false;
          m.setStyle(l === "satellite" && satTiles ? satelliteStyle(satTiles, satCredit) : styleUrl, { diff: false });
          control.current?.show(l);
          if (el.current) el.current.dataset.look = l;
        };
        looker.current = applyLook;
        m.on("style.load", () => {
          styled = true;
          addDots(m, latest.current.homes, latest.current.selected);
          if (!onPlain) setPlain(false);
          if (el.current) el.current.dataset.styled = "true";
        });
        m.on("error", (e) => {
          const message = e.error?.message ?? "a map error";
          console.error("[deal-map]", message);
          if (/worker/i.test(message)) {
            setFailed(true);
            return;
          }
          const fromSource = "sourceId" in e && Boolean((e as { sourceId?: string }).sourceId);
          if (!styled && !fell && !fromSource && styleUrl) {
            fell = true;
            onPlain = true;
            m.setStyle(PLAIN, { diff: false });
            setPlain(true);
          }
        });
        const choose = (id: string, keyboard: boolean, from: HTMLElement | null = null) => {
          const home = latest.current.homes.find((h) => h.id === id);
          if (!home) return;
          latest.current.onSelect(id);
          hover.remove();
          easeToHome(m, home);
          // Over a price tag the card stands clear of it; over a dot, just above.
          theCard.setOffset(TAGGED.includes(heatOf(home)) ? 38 : 12);
          returnTo = keyboard ? from : null;
          theCard.setLngLat([home.lng, home.lat]).setDOMContent(popupContent(home, latest.current.repair)).addTo(m);
          const box = theCard.getElement();
          if (box && !box.dataset.keys) {
            box.dataset.keys = "on";
            box.addEventListener("keydown", (k) => {
              if (k.key === "Escape") {
                k.stopPropagation();
                theCard.remove();
              }
            });
          }
          // Reached with the keyboard: into the card, so its links are next (the page does not scroll for it).
          if (keyboard) box?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
        };
        m.on("click", "rf-dots", (e: MapLayerMouseEvent) => {
          const id = e.features?.[0]?.properties?.id;
          if (typeof id === "string") choose(id, false);
        });
        m.on("click", (e) => {
          hover.remove();
          const onDot = m.getLayer("rf-dots") ? m.queryRenderedFeatures(e.point, { layers: ["rf-dots"] }).length > 0 : false;
          if (!onDot) theCard.remove();
        });
        // The label of the dot under the pointer, kept to the dot it is on as the pointer moves from one to the next.
        const label = (e: MapLayerMouseEvent) => {
          const f = e.features?.[0];
          const heat = f?.properties?.heat as Heat | undefined;
          if (!f || f.geometry.type !== "Point") return;
          hover
            .setLngLat(f.geometry.coordinates as [number, number])
            .setText(`${String(f.properties?.tag ?? "")} · ${heat ? HEAT_WORDS[heat] ?? heat : ""}`)
            .addTo(m);
        };
        m.on("mouseenter", "rf-dots", (e: MapLayerMouseEvent) => {
          m.getCanvas().style.cursor = "pointer";
          label(e);
        });
        m.on("mousemove", "rf-dots", label);
        m.on("mouseleave", "rf-dots", () => {
          m.getCanvas().style.cursor = "";
          hover.remove();
        });
        chooser.current = choose;
        map.current = m;
        el.current.dataset.ready = "true";
        setMade((n) => n + 1);
        latest.current.onReady?.();
      })
      .catch((err: unknown) => {
        console.error("[deal-map] the map could not be drawn", err instanceof Error ? err.message : err);
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      for (const t of laid.values()) t.marker.remove();
      laid.clear();
      card.current?.remove();
      card.current = null;
      control.current = null;
      chooser.current = null;
      looker.current = null;
      map.current?.remove();
      map.current = null;
    };
  }, [styleUrl, satTiles, satCredit]);

  // The look: the map or the satellite photos (the homes stay: the tags are their own elements, the dots come back
  // with the new style).
  useEffect(() => {
    if (applied.current !== look) looker.current?.(look);
  }, [look, made]);

  // The homes: the opportunities as tags (hot ones first for Tab, on top by their own z-index), the rest as dots; a card
  // with the old figures closes; the map shows them all.
  useEffect(() => {
    const m = map.current;
    const L = lib.current;
    if (!m || !L) return;
    for (const t of tags.current.values()) t.marker.remove();
    tags.current.clear();
    card.current?.remove();
    for (const heat of TAGGED) {
      for (const home of homes.filter((h) => heatOf(h) === heat)) {
        const tag = document.createElement("button");
        tag.type = "button";
        tag.className = "rf-tag";
        tag.setAttribute("data-heat", heat);
        tag.setAttribute("data-home-id", home.id);
        tag.setAttribute("aria-label", `${home.address}: asking ${money(home.price)}, ${HEAT_WORDS[heat]}. Press for its card.`);
        const face = document.createElement("span");
        face.textContent = priceTag(home.price);
        tag.appendChild(face);
        // The press stops at the tag: the map's own press would close the card it opens.
        tag.addEventListener("click", (ev) => {
          ev.stopPropagation();
          chooser.current?.(home.id, ev.detail === 0, tag);
        });
        const marker = new L.Marker({ element: tag, anchor: "bottom" }).setLngLat([home.lng, home.lat]).addTo(m);
        tags.current.set(home.id, { marker, tag });
      }
    }
    const source = m.getSource(DOTS) as GeoJSONSource | undefined;
    if (source) void source.setData(dotData(homes));
    if (homes.length) {
      const bounds = new L.LngLatBounds();
      for (const h of homes) bounds.extend([h.lng, h.lat]);
      m.fitBounds(bounds, { padding: { top: 70, bottom: 40, left: 50, right: 60 }, maxZoom: 14, duration: 0 });
    }
    if (el.current) {
      el.current.dataset.pins = String(homes.length);
      el.current.dataset.tags = String(tags.current.size);
    }
  }, [homes, made]);

  // The chosen home stands out: its tag, or a ring round its dot.
  useEffect(() => {
    for (const [id, t] of tags.current) t.tag.setAttribute("data-selected", id === selected ? "true" : "false");
    const m = map.current;
    if (m?.getLayer("rf-dot-chosen")) m.setFilter("rf-dot-chosen", ["==", ["get", "id"], selected ?? ""]);
  }, [selected, homes, made]);

  // Chosen in the list (the same home again too): the map goes to it and opens its card. A map made again, or homes laid
  // again, open nothing by themselves.
  useEffect(() => {
    if (pick === picked.current) return;
    picked.current = pick;
    const id = latest.current.selected;
    if (id) chooser.current?.(id, false);
  }, [pick]);

  return (
    <div>
      <div ref={el} className={`rf-deal-map w-full overflow-hidden rounded-[14px] border border-ink-200 bg-ink-100 ${className}`} data-deal-map role="region" aria-label="Map of the homes for sale" />
      {plain && (
        <p className="mt-2 text-xs text-ink-500" data-deal-map-plain>
          The map&apos;s background could not be loaded just now: the homes are shown on a plain background.
        </p>
      )}
      {failed && (
        <p className="mt-2 text-xs text-ink-500" data-deal-map-failed>
          The map could not be drawn in this browser; every home is in the cards and the list.
        </p>
      )}
    </div>
  );
}
