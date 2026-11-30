"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as LeafletNs from "leaflet";
import type { CircleMarker, LayerGroup, Map as LeafletMap, Marker } from "leaflet";
import type { MapTiles } from "@/lib/map-tiles";
import { AD_RING, STAGE_COLOR, STAGE_LABEL, type MapPin } from "@/lib/admin/traffic-shared";
import { groupWords, placeGroups } from "@/lib/admin/map-spread";
import { coarsePointer, cooperate, createMap, pinKeyboard, reading, removeMap, spreadOffset, trackMoves, whereIs, zooming } from "./map-kit";

type L = typeof LeafletNs;

/** A spot with this many visitors or more shows one badge with their number; pressing it lays them out. */
const GROUP_FROM = 7;

interface Entry {
  pin: MapPin;
  marker: CircleMarker;
  /** The soft pulse around someone on the site now. */
  halo: CircleMarker | null;
  /** Drawn on the map now (a visitor inside a closed group is not). */
  shown: boolean;
}

function lines(pin: MapPin, who: string | undefined): string[] {
  return [...(who ? [who] : []), STAGE_LABEL[pin.stage] + (pin.now ? " · on the site now" : ""), pin.place];
}

/**
 * A tooltip's or a popup's content, built as elements. Every string that reaches the map from the data (a name, a
 * place, a source) goes through here and is set as text: Leaflet makes markup of a string given to it as content, and
 * a place's name comes from a request header.
 */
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
 * many visitors are outside the view. Pressing a pin is not moving the map: the little the map shifts to bring the
 * pin's popup into view does not count, and while a popup is open the map is not fitted again under it. A refresh
 * changes only the pins that changed: the others, an open popup and a tooltip stay as they are.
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
  const keys = useRef<ReturnType<typeof pinKeyboard> | null>(null);
  const movedRef = useRef(false);
  const fullRef = useRef(false);
  const fittedFor = useRef<string | null>(null);
  /** The picture on the map has not been fitted to yet (a new time or filter, or no pins so far). */
  const needsFit = useRef(true);
  const drawn = useRef(false);
  const fromMap = useRef(false);
  /** A layout is running ("yes"), and another was asked for while it ran ("again"). */
  const laying = useRef<"no" | "yes" | "again">("no");
  /** The layout, for a badge to call when it is pressed (it is made inside the layout itself). */
  const again = useRef<() => void>(() => {});
  const latest = useRef({ pins, names, onSelect, selected });
  // The map as it was made, counted: a map made again (another background, a second mount) gets its pins again.
  const [made, setMade] = useState(0);
  const [moved, setMoved] = useState(false);
  const [outside, setOutside] = useState(0);
  // A visitor's card is open on the map (the map is then not fitted again under it, and the line says so).
  const [cardOpen, setCardOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  // The background by what it is, not by the object that says it: a page rendered again on the server hands over an
  // equal object of a new identity, and that must not make the map again (the review of 2026-11-30).
  const tileUrl = tiles?.url ?? null;
  const tileCredit = tiles?.attribution ?? "";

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
    setCardOpen(reading(m));
    const at = whereIs(m);
    el.current.dataset.center = at.center;
    el.current.dataset.zoom = at.zoom;
    // What the map holds, for the walks: every pin, pulse and badge it was given and has not given back.
    if (layer.current) el.current.dataset.layers = String(layer.current.getLayers().length);
  }, []);

  /** The pin's element as a thing that can be reached: by a walk (data-*), by the keyboard and by a screen reader. */
  const dress = useCallback(
    (e: Entry) => {
      const dot = e.marker.getElement?.() as SVGElement | undefined;
      if (!dot) return;
      const text = lines(e.pin, latest.current.names.get(e.pin.visitor)).join(" · ");
      dot.setAttribute("data-stage", e.pin.stage);
      dot.setAttribute("data-visitor", e.pin.visitor);
      dot.setAttribute("data-now", e.pin.now ? "true" : "false");
      dot.setAttribute("role", "button");
      dot.setAttribute("aria-label", `${text}. Press Enter for more; the arrow keys go to the next visitor.`);
      // One tab stop for all the pins, the arrow keys between them, and the map goes to a pin that is out of view.
      keys.current?.add(dot, e.marker, () => {
        choose(e.pin.visitor);
        auto.current(() => e.marker.openPopup());
      });
    },
    [choose],
  );

  /** One layout, as `layout` below runs it (never inside itself). */
  const layoutOnce = useCallback(() => {
    const L = leaflet.current;
    const m = map.current;
    const group = layer.current;
    if (!L || !m || !group) return;
    const zoom = m.getZoom();
    // Oldest first: a visitor keeps their place in the ring when newer ones arrive.
    const groups = new Map<string, Entry[]>();
    where.current.clear();
    for (const [key, members] of placeGroups([...latest.current.pins].reverse())) {
      const there = members.flatMap((pin) => entries.current.get(pin.visitor) ?? []);
      if (there.length) groups.set(key, there);
      for (const pin of members) where.current.set(pin.visitor, key);
    }
    const show = (e: Entry, on: boolean) => {
      if (e.shown === on) return;
      e.shown = on;
      if (on) {
        if (e.halo) group.addLayer(e.halo);
        group.addLayer(e.marker);
      } else {
        e.marker.closePopup();
        // Given back to the group, not only taken off the map: the group would keep it for ever.
        group.removeLayer(e.marker);
        if (e.halo) group.removeLayer(e.halo);
      }
    };
    const wanted = new Set<string>();
    for (const [key, members] of groups) {
      // The spot's middle: the middle of its visitors, who each stand a hair off it.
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
        dress(e);
      });
      if (!crowd) continue;
      wanted.add(key);
      const now = members.filter((e) => e.pin.now).length;
      const words = `${members.length} visitors ${groupWords(members.map((e) => e.pin))}${now ? ` · ${now} on the site now` : ""}. ${open ? "Press to close." : "Press to show each."}`;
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
        badge.bindTooltip(box([words]), { direction: "top", offset: [0, -16] });
        group.addLayer(badge);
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
      // As an element, never as a string: the place in the words comes from a request header.
      badge.setTooltipContent(box([words]));
    }
    for (const [key, badge] of badges.current) {
      if (wanted.has(key)) continue;
      group.removeLayer(badge);
      badges.current.delete(key);
      opened.current.delete(key);
    }
    keys.current?.refresh();
    if (el.current) el.current.dataset.shown = String([...entries.current.values()].filter((e) => e.shown).length);
  }, [dress]);

  /**
   * Each visitor on their place: alone on the spot, a few in a ring around it, a crowd behind one badge.
   *
   * Never inside itself: taking a pin off the map closes its card, and a card closing can fit and lay out the map
   * again, half-way through this one (the re-check of 2026-11-30 found a ring left about 5 px across). A call that
   * comes while a layout runs is run once, after it.
   */
  const layout = useCallback(() => {
    if (laying.current !== "no") {
      laying.current = "again";
      return;
    }
    // Read through a function: whatever a layout sets while it runs is what the loop must see.
    const askedAgain = () => laying.current === "again";
    try {
      do {
        laying.current = "yes";
        layoutOnce();
      } while (askedAgain());
    } finally {
      laying.current = "no";
    }
  }, [layoutOnce]);


  useEffect(() => {
    again.current = layout;
  }, [layout]);

  /**
   * How far out the map may zoom: as far as the world still fills the map's height (the world is 256 px tall at zoom
   * 0 and doubles each step), so no grey band shows above or below it; zoom 1 at the furthest. A phone's map (440 px)
   * may go to zoom 1, where the whole world's width fits and visitors as far apart as London and Honolulu can all be
   * shown; a taller map stops at 2. Changing it is the page's own move, never the owner's.
   */
  const fillHeight = useCallback((m: LeafletMap) => {
    const height = m.getSize().y;
    if (!(height > 0)) return;
    const least = Math.max(1, Math.ceil(Math.log2(height / 256)));
    if (m.getMinZoom() !== least) auto.current(() => m.setMinZoom(least));
  }, []);

  const fit = useCallback(() => {
    const L = leaflet.current;
    const m = map.current;
    const all = latest.current.pins;
    if (!L || !m || all.length === 0) return;
    // No easing: the pins are placed again right after, on the zoom the map really has.
    auto.current(() => m.fitBounds(L.latLngBounds(all.map((p) => [p.lat, p.lng] as [number, number])).pad(0.3), { maxZoom: 9, animate: false }));
  }, []);

  // The map itself. Leaflet reads the window, so it is loaded in the browser only.
  useEffect(() => {
    let gone = false;
    let off = () => {};
    const host = el.current;
    const placed = entries.current;
    const counted = badges.current;
    const open = opened.current;
    const places = where.current;
    void import("leaflet").then((L) => {
      if (gone || !host || !frame.current || map.current) return;
      const m = createMap(L, host, tileUrl ? { url: tileUrl, attribution: tileCredit } : null, { center: [39.5, -98.35], zoom: 3, maxZoom: 12 });
      leaflet.current = L;
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      const moves = trackMoves(m, () => {
        movedRef.current = true;
        setMoved(true);
      });
      auto.current = moves.auto;
      fillHeight(m);
      // The pins in the order of the list: newest first.
      keys.current = pinKeyboard(
        m,
        () => auto.current,
        () =>
          latest.current.pins.flatMap((p) => {
            const e = entries.current.get(p.visitor);
            const dot = e?.shown ? (e.marker.getElement?.() as SVGElement | undefined) : undefined;
            return dot ? [dot] : [];
          }),
      );
      const quiet = cooperate(m, frame.current, setHint, () => fullRef.current);
      const settle = () => {
        layout();
        measure();
      };
      // A card closed on a map that was never moved: it shows everyone again (it was held while it was read). After
      // whatever closed it has finished: a layout takes a pin off the map, which closes its card, and fitting the map
      // in the middle of that layout would leave the rest of it on the old zoom.
      const closed = () =>
        queueMicrotask(() => {
          if (map.current !== m || movedRef.current || reading(m)) return settle();
          const bounds = m.getBounds();
          if (latest.current.pins.some((p) => !bounds.contains([p.lat, p.lng]))) fit();
          settle();
        });
      // The map's box changed size (the window, a phone turned, full screen): Leaflet has measured it again; a map the
      // owner has not moved shows everyone in the room it has now, unless a card is being read.
      const resized = () =>
        queueMicrotask(() => {
          if (map.current !== m) return;
          fillHeight(m);
          if (!movedRef.current && !reading(m)) fit();
          settle();
        });
      m.on("zoomend", settle);
      m.on("moveend", measure);
      m.on("popupclose", closed);
      m.on("popupopen", measure);
      m.on("resize", resized);
      off = () => {
        moves.off();
        quiet();
        m.off("zoomend", settle);
        m.off("moveend", measure);
        m.off("popupclose", closed);
        m.off("popupopen", measure);
        m.off("resize", resized);
        removeMap(L, m);
      };
      host.dataset.ready = "true";
      setMade((n) => n + 1);
    });
    return () => {
      gone = true;
      off();
      if (host) delete host.dataset.ready;
      map.current = null;
      layer.current = null;
      leaflet.current = null;
      keys.current = null;
      auto.current = (move) => move();
      placed.clear();
      counted.clear();
      open.clear();
      places.clear();
      drawn.current = false;
      fittedFor.current = null;
      needsFit.current = true;
      movedRef.current = false;
    };
  }, [tileUrl, tileCredit, layout, measure, fit, fillHeight]);

  // The pins: only what changed since the last refresh is touched.
  useEffect(() => {
    const L = leaflet.current;
    const m = map.current;
    const group = layer.current;
    if (made === 0 || !L || !m || !group) return;
    latest.current = { ...latest.current, pins, names };
    // A new time or filter is a new picture: the map fits to it, whatever was done to the old one.
    const newPicture = fittedFor.current !== fitKey;
    const here = new Set(pins.map((p) => p.visitor));
    for (const [visitor, e] of entries.current) {
      if (here.has(visitor)) continue;
      // A visitor who left: given back to the group (it holds every layer it was given until told otherwise).
      group.removeLayer(e.marker);
      if (e.halo) group.removeLayer(e.halo);
      e.marker.unbindPopup().unbindTooltip().off();
      entries.current.delete(visitor);
    }
    // Oldest first, so the newest lie on top.
    for (const pin of [...pins].reverse()) {
      const style = { radius: 8, color: pin.ad ? AD_RING : "#ffffff", weight: pin.ad ? 3 : 2, fillColor: STAGE_COLOR[pin.stage], fillOpacity: 0.95 };
      let e = entries.current.get(pin.visitor);
      if (!e) {
        // A pin that arrives on a refresh eases in; the ones a picture opens with are simply there.
        const marker = L.circleMarker([pin.lat, pin.lng], { ...style, className: drawn.current && !newPicture ? "rf-pin-in" : "", bubblingMouseEvents: false });
        const fresh: Entry = { pin, marker, halo: null, shown: false };
        marker
          .bindPopup(() => box([...lines(fresh.pin, latest.current.names.get(fresh.pin.visitor)), `From ${fresh.pin.source}${fresh.pin.ad ? " · an ad" : ""}`]), { maxWidth: 260 })
          .bindTooltip(() => box(lines(fresh.pin, latest.current.names.get(fresh.pin.visitor))), { direction: "top", offset: [0, -10], opacity: 1 })
          .on("click", () => choose(fresh.pin.visitor))
          // The popup says what the tooltip says, and more: the two are never open over each other.
          .on("popupopen", () => marker.closeTooltip())
          .on("tooltipopen", () => {
            if (marker.isPopupOpen()) queueMicrotask(() => marker.closeTooltip());
          });
        entries.current.set(pin.visitor, fresh);
        e = fresh;
      } else {
        const was = e.pin;
        e.pin = pin;
        if (was.stage !== pin.stage || was.ad !== pin.ad) e.marker.setStyle(style);
      }
      if (pin.now && !e.halo) {
        e.halo = L.circleMarker([pin.lat, pin.lng], { radius: 15, stroke: false, fillColor: STAGE_COLOR[pin.stage], fillOpacity: 0.22, className: "rf-pulse", interactive: false });
        if (e.shown) {
          group.addLayer(e.halo);
          e.halo.bringToBack();
        }
      } else if (!pin.now && e.halo) {
        group.removeLayer(e.halo);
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
    // someone turns up outside the view. Not under a popup that is open: someone is reading it.
    if (pins.length > 0 && !movedRef.current) {
      const bounds = m.getBounds();
      if (needsFit.current || (!reading(m) && pins.some((p) => !bounds.contains([p.lat, p.lng])))) fit();
      needsFit.current = false;
    }
    layout();
    measure();
    drawn.current = true;
    if (el.current) el.current.dataset.pins = String(pins.length);
  }, [pins, names, fitKey, made, fit, layout, measure, choose]);

  // A person chosen in the list: the map goes to their pin and opens it. One chosen on the map itself moves nothing.
  useEffect(() => {
    if (!selected || made === 0) return;
    const m = map.current;
    if (!m || !entries.current.has(selected)) return;
    if (fromMap.current) {
      fromMap.current = false;
      return;
    }
    const go = () => {
      const e = entries.current.get(selected);
      if (map.current !== m || !e || latest.current.selected !== selected) return;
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
    };
    // In the middle of an eased zoom the move would be undone when the zoom ends: it waits for that.
    if (zooming(m)) m.once("zoomend", () => queueMicrotask(go));
    else go();
  }, [selected, made, layout, measure]);

  // Full screen: the map takes the window, the page under it does not scroll, Escape gives the page back.
  useEffect(() => {
    fullRef.current = full;
    const m = map.current;
    // On a phone the page cannot scroll under a map that fills it: one finger moves the map there.
    if (m && coarsePointer()) {
      if (full) m.dragging.enable();
      else m.dragging.disable();
    }
    const raf = requestAnimationFrame(() => {
      if (!m || map.current !== m) return;
      auto.current(() => m.invalidateSize({ pan: false }));
      fillHeight(m);
      // An untouched map still shows everyone, in the room it has now.
      if (!movedRef.current) fit();
      layout();
      measure();
    });
    if (!full) return () => cancelAnimationFrame(raf);
    const before = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFull(false);
        return;
      }
      if (e.key !== "Tab" || !frame.current) return;
      // Tab stays inside: there is nothing else on the screen to go to.
      const stops = [...frame.current.querySelectorAll<HTMLElement | SVGElement>('button, a[href], [tabindex="0"]')].filter((s) => s.getClientRects().length > 0);
      if (stops.length === 0) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (at <= 0 ? stops[stops.length - 1] : null) : at === -1 || at === stops.length - 1 ? stops[0] : null;
      if (!to) return;
      e.preventDefault();
      to.focus({ preventScroll: true });
    };
    // On its way down: the map takes Escape for itself when it closes a popup, and this one must still leave.
    window.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.documentElement.style.overflow = before;
      window.removeEventListener("keydown", onKey, true);
    };
  }, [full, fit, layout, measure, fillHeight]);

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
        : outside > 0
          ? cardOpen
            ? // The map is not fitted again under a card that is being read.
              `${outside} more outside this view while a visitor's card is open. Close it and the map shows everyone again.`
            : `${outside} more outside this view.`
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
          {/* Its words say which way it goes; it is not a switch that is "pressed". */}
          <button type="button" onClick={() => setFull((v) => !v)} className="inline-flex min-h-9 items-center rounded-[8px] border border-ink-200 bg-white px-3 text-[13px] font-semibold text-ink-700 hover:border-ink-400" data-traffic-map-full>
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
          aria-label="Map of the visitors, coloured by what each is doing. Drag to move it; double-click or use the plus and minus buttons to zoom. Tab reaches a visitor's pin, and the arrow keys go from pin to pin."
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
