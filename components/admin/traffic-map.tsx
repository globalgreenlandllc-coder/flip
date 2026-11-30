"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as LeafletNs from "leaflet";
import type { CircleMarker, LayerGroup, Map as LeafletMap, Marker } from "leaflet";
import type { MapTiles } from "@/lib/map-tiles";
import { AD_RING, STAGE_COLOR, STAGE_LABEL, type MapPin } from "@/lib/admin/traffic-shared";
import { cooperate, createMap, removeMap, spreadOffset, trackMoves, whereIs } from "./map-kit";

type L = typeof LeafletNs;

/** A city with this many visitors or more shows one badge with their number; pressing it lays them out. */
const GROUP_FROM = 7;

interface Entry {
  pin: MapPin;
  marker: CircleMarker;
  /** The soft pulse around someone on the site now. */
  halo: CircleMarker | null;
  /** Drawn on the map now (a visitor inside a closed group is not). */
  shown: boolean;
}

/**
 * The visitors of one city, as one group: they share the city's middle (as Vercel reads it), each moved a hair by the
 * server so they are not one dot (lib/admin/traffic.ts mapPins). At the zoom a country is seen at that hair is under a
 * pixel, so the map lays a city's visitors out itself. The city is told by its name; two places that happen to share a
 * name but lie apart (more than a tenth of a degree) are two groups.
 */
function spots(pins: MapPin[]): Map<string, MapPin[]> {
  const out = new Map<string, MapPin[]>();
  for (const pin of pins) {
    let key = pin.place;
    for (let n = 2; ; n++) {
      const first = out.get(key)?.[0];
      if (!first || (Math.abs(first.lat - pin.lat) < 0.1 && Math.abs(first.lng - pin.lng) < 0.1)) break;
      key = `${pin.place} #${n}`;
    }
    out.set(key, [...(out.get(key) ?? []), pin]);
  }
  return out;
}

function lines(pin: MapPin, who: string | undefined): string[] {
  return [...(who ? [who] : []), STAGE_LABEL[pin.stage] + (pin.now ? " · on the site now" : ""), pin.place];
}

/** The tooltip and the popup, built as elements: a name and a place are set as text, never as markup. */
function box(texts: string[]): HTMLElement {
  const el = document.createElement("div");
  el.className = "space-y-0.5 text-[13px] leading-snug";
  texts.forEach((text, i) => {
    const line = document.createElement("div");
    line.textContent = text;
    if (i === 0) line.className = "font-semibold";
    el.append(line);
  });
  return el;
}

/**
 * Where the visitors are: one pin per visitor, coloured by what they are doing (the legend beside the map says which
 * colour is which), a violet ring for a visitor from an ad, a soft pulse around anyone on the site now.
 *
 * It moves like a map and stays where the owner put it (2026-11-30): it fits to the pins when it opens and when the
 * time or the filter changes (`fitKey`), and follows new visitors only until he drags or zooms. After that a refresh
 * adds and removes pins and never moves the map; "Show everyone" fits it again, and the line over the map says how
 * many visitors are outside the view. A refresh changes only the pins that changed: the others, an open popup and a
 * tooltip stay as they are.
 *
 * `names`: who each signed-in visitor is, for the tooltip, from the list under the map (nobody else has a name).
 */
export function TrafficMap({
  pins,
  names,
  tiles,
  selected,
  onSelect,
  fitKey,
  every,
}: {
  pins: MapPin[];
  names: ReadonlyMap<string, string>;
  tiles: MapTiles | null;
  selected: string | null;
  onSelect: (visitor: string) => void;
  /** The time and the filter the pins are for: when it changes, the map fits to them again. */
  fitKey: string;
  /** Seconds between refreshes, for the words over the map. */
  every: number;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement>(null);
  const leaflet = useRef<L | null>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const entries = useRef(new Map<string, Entry>());
  const badges = useRef(new Map<string, Marker>());
  const opened = useRef(new Set<string>());
  /** Which group each visitor is in, as the last layout had it. */
  const where = useRef(new Map<string, string>());
  const auto = useRef<(move: () => void) => void>((move) => move());
  const movedRef = useRef(false);
  const fittedFor = useRef<string | null>(null);
  /** The picture on the map has not been fitted to yet (a new time or filter, or no pins so far). */
  const needsFit = useRef(true);
  const drawn = useRef(false);
  const fromMap = useRef(false);
  /** The layout, for a badge to call when it is pressed (it is made inside the layout itself). */
  const again = useRef<() => void>(() => {});
  const latest = useRef({ pins, names, onSelect, selected });
  const [ready, setReady] = useState(false);
  const [moved, setMoved] = useState(false);
  const [outside, setOutside] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    latest.current = { pins, names, onSelect, selected };
  }, [pins, names, onSelect, selected]);

  /** A visitor chosen on the map itself: the list marks them, and the map stays as it is. */
  const choose = useCallback((visitor: string) => {
    // Only a choice that changes who is chosen reaches the effect below, which is what clears the mark.
    if (latest.current.selected !== visitor) fromMap.current = true;
    latest.current.onSelect(visitor);
  }, []);

  /** How many visitors are not in the view, and where the map is (for the page's words and the walks). */
  const measure = useCallback(() => {
    const m = map.current;
    if (!m || !el.current) return;
    const bounds = m.getBounds();
    setOutside(latest.current.pins.filter((p) => !bounds.contains([p.lat, p.lng])).length);
    const at = whereIs(m);
    el.current.dataset.center = at.center;
    el.current.dataset.zoom = at.zoom;
  }, []);

  /** The pin's element as a thing that can be reached: by a walk (data-*), by the keyboard and by a screen reader. */
  const dress = useCallback((e: Entry) => {
    const dot = e.marker.getElement?.() as SVGElement | undefined;
    if (!dot) return;
    const text = lines(e.pin, latest.current.names.get(e.pin.visitor)).join(" · ");
    dot.setAttribute("data-stage", e.pin.stage);
    dot.setAttribute("data-visitor", e.pin.visitor);
    dot.setAttribute("data-now", e.pin.now ? "true" : "false");
    dot.setAttribute("tabindex", "0");
    dot.setAttribute("role", "button");
    dot.setAttribute("aria-label", `${text}. Press Enter for more.`);
    if (dot.dataset.dressed) return;
    dot.dataset.dressed = "true";
    dot.addEventListener("focus", () => e.marker.openTooltip());
    dot.addEventListener("blur", () => e.marker.closeTooltip());
    dot.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      choose(e.pin.visitor);
      e.marker.openPopup();
    });
  }, [choose]);

  /** Each visitor on their place: alone on the city's spot, a few in a ring around it, a crowd behind one badge. */
  const layout = useCallback(() => {
    const L = leaflet.current;
    const m = map.current;
    const group = layer.current;
    if (!L || !m || !group) return;
    const zoom = m.getZoom();
    // Oldest first: a visitor keeps their place in the ring when newer ones arrive.
    const groups = new Map<string, Entry[]>();
    where.current.clear();
    for (const [key, members] of spots([...latest.current.pins].reverse())) {
      const there = members.flatMap((pin) => entries.current.get(pin.visitor) ?? []);
      if (there.length) groups.set(key, there);
      for (const pin of members) where.current.set(pin.visitor, key);
    }
    const show = (e: Entry, on: boolean) => {
      if (e.shown === on) return;
      e.shown = on;
      if (on) {
        if (e.halo) e.halo.addTo(group);
        e.marker.addTo(group);
        dress(e);
      } else {
        e.marker.closePopup();
        e.marker.remove();
        e.halo?.remove();
      }
    };
    const wanted = new Set<string>();
    for (const [key, members] of groups) {
      // The city's middle: the middle of its visitors, who each stand a hair off it.
      const center = L.latLng(members.reduce((sum, e) => sum + e.pin.lat, 0) / members.length, members.reduce((sum, e) => sum + e.pin.lng, 0) / members.length);
      const crowd = members.length >= GROUP_FROM;
      const open = !crowd || opened.current.has(key);
      const origin = m.project(center, zoom);
      members.forEach((e, i) => {
        show(e, open);
        if (!open) return;
        const [dx, dy] = spreadOffset(i, members.length);
        const at = m.unproject(origin.add([dx, dy]), zoom);
        e.marker.setLatLng(at);
        e.halo?.setLatLng(at);
      });
      if (!crowd) continue;
      wanted.add(key);
      const now = members.filter((e) => e.pin.now).length;
      const words = `${members.length} visitors in ${members[0].pin.place}${now ? ` · ${now} on the site now` : ""}. ${open ? "Press to close." : "Press to show each."}`;
      let badge = badges.current.get(key);
      badge?.setLatLng(center);
      if (!badge) {
        const face = document.createElement("div");
        face.setAttribute("role", "button");
        face.tabIndex = 0;
        face.dataset.trafficBadge = key;
        const toggle = () => {
          if (opened.current.has(key)) opened.current.delete(key);
          else opened.current.add(key);
          again.current();
        };
        face.addEventListener("keydown", (ev) => {
          if (ev.key !== "Enter" && ev.key !== " ") return;
          ev.preventDefault();
          toggle();
        });
        badge = L.marker(center, { icon: L.divIcon({ className: "rf-map-badge", html: face, iconSize: [36, 36], iconAnchor: [18, 18] }), keyboard: false, zIndexOffset: 500 });
        badge.on("click", toggle);
        badge.bindTooltip("", { direction: "top", offset: [0, -16] });
        badge.addTo(group);
        badges.current.set(key, badge);
      }
      const face = badge.getElement()?.firstElementChild as HTMLElement | null;
      if (face) {
        face.textContent = open ? "×" : String(members.length);
        face.dataset.open = open ? "true" : "false";
        face.dataset.count = String(members.length);
        face.setAttribute("aria-label", words);
        face.setAttribute("aria-expanded", open ? "true" : "false");
      }
      badge.setTooltipContent(words);
    }
    for (const [key, badge] of badges.current) {
      if (wanted.has(key)) continue;
      badge.remove();
      badges.current.delete(key);
      opened.current.delete(key);
    }
    if (el.current) el.current.dataset.shown = String([...entries.current.values()].filter((e) => e.shown).length);
  }, [dress]);

  useEffect(() => {
    again.current = layout;
  }, [layout]);

  const fit = useCallback(() => {
    const L = leaflet.current;
    const m = map.current;
    const all = latest.current.pins;
    if (!L || !m || all.length === 0) return;
    // No easing: the pins are placed again right after, on the zoom the map really has.
    auto.current(() => m.fitBounds(L.latLngBounds(all.map((p) => [p.lat, p.lng] as [number, number])).pad(0.3), { maxZoom: 9, animate: false }));
  }, []);

  // The map itself, once. Leaflet reads the window, so it is loaded in the browser only.
  useEffect(() => {
    let gone = false;
    let off = () => {};
    const placed = entries.current;
    const counted = badges.current;
    void import("leaflet").then((L) => {
      if (gone || !el.current || !frame.current || map.current) return;
      const m = createMap(L, el.current, tiles, { center: [39.5, -98.35], zoom: 3, maxZoom: 12 });
      leaflet.current = L;
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      const moves = trackMoves(m, () => {
        movedRef.current = true;
        setMoved(true);
      });
      auto.current = moves.auto;
      const quiet = cooperate(m, frame.current, setHint);
      const settle = () => {
        layout();
        measure();
      };
      m.on("zoomend", settle);
      m.on("moveend", measure);
      off = () => {
        moves.off();
        quiet();
        m.off("zoomend", settle);
        m.off("moveend", measure);
      };
      el.current.dataset.ready = "true";
      setReady(true);
    });
    return () => {
      gone = true;
      off();
      removeMap(map.current);
      map.current = null;
      layer.current = null;
      leaflet.current = null;
      placed.clear();
      counted.clear();
      drawn.current = false;
      fittedFor.current = null;
      needsFit.current = true;
      movedRef.current = false;
    };
  }, [tiles, layout, measure]);

  // The pins: only what changed since the last refresh is touched.
  useEffect(() => {
    const L = leaflet.current;
    const m = map.current;
    const group = layer.current;
    if (!ready || !L || !m || !group) return;
    latest.current = { ...latest.current, pins, names };
    // A new time or filter is a new picture: the map fits to it, whatever was done to the old one.
    const newPicture = fittedFor.current !== fitKey;
    const here = new Set(pins.map((p) => p.visitor));
    for (const [visitor, e] of entries.current) {
      if (here.has(visitor)) continue;
      e.marker.remove();
      e.halo?.remove();
      entries.current.delete(visitor);
    }
    // Oldest first, so the newest lie on top.
    for (const pin of [...pins].reverse()) {
      const style = { radius: 8, color: pin.ad ? AD_RING : "#ffffff", weight: pin.ad ? 3 : 2, fillColor: STAGE_COLOR[pin.stage], fillOpacity: 0.95 };
      let e = entries.current.get(pin.visitor);
      if (!e) {
        // A pin that arrives on a refresh eases in; the ones a picture opens with are simply there.
        const marker = L.circleMarker([pin.lat, pin.lng], { ...style, className: drawn.current && !newPicture ? "rf-pin-in" : "", bubblingMouseEvents: false });
        const made: Entry = { pin, marker, halo: null, shown: false };
        marker
          .bindPopup(() => box([...lines(made.pin, latest.current.names.get(made.pin.visitor)), `From ${made.pin.source}${made.pin.ad ? " · an ad" : ""}`]), { maxWidth: 260 })
          .bindTooltip(() => box(lines(made.pin, latest.current.names.get(made.pin.visitor))), { direction: "top", offset: [0, -10], opacity: 1 })
          .on("click", () => choose(made.pin.visitor))
          // The popup says what the tooltip says, and more: the two are never open over each other.
          .on("popupopen", () => marker.closeTooltip())
          .on("tooltipopen", () => {
            if (marker.isPopupOpen()) queueMicrotask(() => marker.closeTooltip());
          });
        entries.current.set(pin.visitor, made);
        e = made;
      } else {
        const was = e.pin;
        e.pin = pin;
        if (was.stage !== pin.stage || was.ad !== pin.ad) e.marker.setStyle(style);
      }
      if (pin.now && !e.halo) {
        e.halo = L.circleMarker([pin.lat, pin.lng], { radius: 15, stroke: false, fillColor: STAGE_COLOR[pin.stage], fillOpacity: 0.22, className: "rf-pulse", interactive: false });
        if (e.shown) {
          e.halo.addTo(group);
          e.halo.bringToBack();
        }
      } else if (!pin.now && e.halo) {
        e.halo.remove();
        e.halo = null;
      } else if (e.halo) {
        e.halo.setStyle({ fillColor: STAGE_COLOR[pin.stage] });
      }
    }
    if (newPicture) {
      fittedFor.current = fitKey;
      needsFit.current = true;
      movedRef.current = false;
      setMoved(false);
    }
    // Until the owner moves the map it shows everyone: it fits to a new picture's first pins, and again whenever
    // someone turns up outside the view.
    if (pins.length > 0 && !movedRef.current) {
      const bounds = m.getBounds();
      if (needsFit.current || pins.some((p) => !bounds.contains([p.lat, p.lng]))) fit();
      needsFit.current = false;
    }
    layout();
    for (const e of entries.current.values()) if (e.shown) dress(e);
    measure();
    drawn.current = true;
    if (el.current) el.current.dataset.pins = String(pins.length);
  }, [pins, names, fitKey, ready, fit, layout, measure, dress, choose]);

  // A person chosen in the list: the map goes to their pin and opens it. One chosen on the map itself moves nothing.
  useEffect(() => {
    if (!selected || !ready) return;
    const m = map.current;
    const e = entries.current.get(selected);
    if (!m || !e) return;
    if (fromMap.current) {
      fromMap.current = false;
      return;
    }
    // Inside a closed group: the group opens, so their pin is there to go to.
    if (!e.shown) {
      const group = where.current.get(selected);
      if (group) opened.current.add(group);
      layout();
    }
    // From here the map is where he asked it to be: a refresh does not take it back to everyone.
    movedRef.current = true;
    setMoved(true);
    auto.current(() => {
      m.setView([e.pin.lat, e.pin.lng], Math.max(m.getZoom(), 7), { animate: false });
    });
    // On the new zoom each pin has its place; the view then goes to where this one really stands.
    layout();
    auto.current(() => m.panTo(e.marker.getLatLng(), { animate: false }));
    auto.current(() => e.marker.openPopup());
    measure();
  }, [selected, ready, layout, measure]);

  // Full screen: the map takes the window, the page under it does not scroll, Escape gives the page back.
  useEffect(() => {
    const m = map.current;
    const raf = requestAnimationFrame(() => {
      if (!m) return;
      auto.current(() => m.invalidateSize({ pan: false }));
      measure();
    });
    if (!full) return () => cancelAnimationFrame(raf);
    const before = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    // On its way down: the map takes Escape for itself when it closes a popup, and this one must still leave.
    window.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.documentElement.style.overflow = before;
      window.removeEventListener("keydown", onKey, true);
    };
  }, [full, measure]);

  const everyone = () => {
    movedRef.current = false;
    needsFit.current = false;
    setMoved(false);
    fit();
    layout();
    measure();
  };

  const total = pins.length;
  const status =
    total === 0
      ? "Nobody to show in this time."
      : moved
        ? outside > 0
          ? `${outside} more outside this view. The map stays where you put it.`
          : "Everyone is in this view. The map stays where you put it."
        : "Showing everyone. Drag or zoom, and the map stays where you put it.";

  return (
    <div
      ref={frame}
      className={full ? "fixed inset-0 z-50 flex flex-col gap-3 bg-canvas p-3 sm:p-5" : "flex min-w-0 flex-col gap-3"}
      data-traffic-map-frame
      data-full={full ? "true" : "false"}
      data-moved={moved ? "true" : "false"}
      data-outside={outside}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 text-xs text-ink-700" role="status" data-traffic-map-status>
          {status} <span className="text-ink-500">The pins update every {every} seconds.</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {moved && total > 0 && (
            <button type="button" onClick={everyone} className="inline-flex min-h-9 items-center rounded-[8px] border border-ink-950 bg-ink-950 px-3 text-[13px] font-semibold text-white" data-traffic-map-everyone>
              Show everyone
            </button>
          )}
          <button
            type="button"
            onClick={() => setFull((v) => !v)}
            aria-pressed={full}
            className="inline-flex min-h-9 items-center rounded-[8px] border border-ink-200 bg-white px-3 text-[13px] font-semibold text-ink-700 hover:border-ink-400"
            data-traffic-map-full
          >
            {full ? "Close full screen" : "Full screen"}
          </button>
        </div>
      </div>
      {/* Its own stacking context: the map's layers stay under the page's header, and the hint over the map. */}
      <div className={`relative isolate min-w-0 ${full ? "min-h-0 flex-1" : ""}`}>
        <div
          ref={el}
          className={`w-full overflow-hidden rounded-[14px] border border-ink-200 bg-ink-100 ${full ? "h-full" : "h-[440px] sm:h-[560px]"}`}
          data-traffic-map
          role="region"
          aria-label="Map of the visitors, coloured by what each is doing. Drag to move it; double-click or use the plus and minus buttons to zoom."
        />
        {hint && (
          <p className="pointer-events-none absolute inset-x-0 top-1/2 z-[1100] mx-auto w-fit max-w-[90%] -translate-y-1/2 rounded-[10px] bg-ink-950/90 px-4 py-2.5 text-center text-sm font-semibold text-white" role="status" data-traffic-map-hint>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
