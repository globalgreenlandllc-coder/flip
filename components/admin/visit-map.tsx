"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type * as LeafletNs from "leaflet";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import type { MapTiles } from "@/lib/map-tiles";
import type { Pin } from "@/lib/admin/stats";
import { cooperate, createMap, pinKeyboard, removeMap, trackMoves, whereIs } from "./map-kit";

type L = typeof LeafletNs;

/** A pin's size grows with the visitors there, by area, so a city with four times the visitors is twice as wide. */
const radius = (visitors: number, most: number) => 6 + 14 * Math.sqrt(visitors / Math.max(1, most));

const words = (pin: Pin) => [pin.place, `${pin.visitors} visitor${pin.visitors === 1 ? "" : "s"} · ${pin.visits} page${pin.visits === 1 ? "" : "s"} seen`];

/** The tooltip and the popup, built as elements: the place's name came from a request header and is set as text, never as markup. */
function box(pin: Pin): HTMLElement {
  const el = document.createElement("div");
  el.className = "space-y-0.5 text-[13px]";
  words(pin).forEach((text, i) => {
    const line = document.createElement("div");
    line.textContent = text;
    if (i === 0) line.className = "font-semibold";
    el.append(line);
  });
  return el;
}

/**
 * Where visitors came from: one pin per city, sized by its visitors. The place is the city of the internet address.
 * It moves like the Traffic map (components/admin/map-kit.ts): it fits to the pins of the days shown, and once the
 * owner has dragged or zoomed it stays where he put it until he asks for everyone again.
 */
export function VisitMap({ pins, tiles }: { pins: Pin[]; tiles: MapTiles | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement>(null);
  const leaflet = useRef<L | null>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const auto = useRef<(move: () => void) => void>((move) => move());
  const keys = useRef<ReturnType<typeof pinKeyboard> | null>(null);
  const dots = useRef<SVGElement[]>([]);
  const latest = useRef(pins);
  // The map as it was made, counted: a map made again gets its pins again (see below).
  const [made, setMade] = useState(0);
  const [moved, setMoved] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  // The pins as what they say: the map is drawn and fitted again only when they change, not when the page re-renders.
  const shape = pins.map((p) => `${p.lat},${p.lng},${p.visitors},${p.visits},${p.place}`).join(";");
  // The background by what it is, not by the object that says it. The page's 7 / 30 / 90 days links render it again
  // on the server and hand over an equal object of a new identity: the map must not be made again for that, and
  // when it is made again for a real reason it must get its pins (the review of 2026-11-30: with a background on, as
  // in production, the map came back empty after a range was pressed).
  const tileUrl = tiles?.url ?? null;
  const tileCredit = tiles?.attribution ?? "";

  useEffect(() => {
    latest.current = pins;
  }, [pins]);

  const note = useCallback(() => {
    if (!map.current || !el.current) return;
    const at = whereIs(map.current);
    el.current.dataset.center = at.center;
    el.current.dataset.zoom = at.zoom;
  }, []);

  const fit = useCallback(() => {
    const L = leaflet.current;
    const m = map.current;
    const all = latest.current;
    if (!L || !m || all.length === 0) return;
    auto.current(() => m.fitBounds(L.latLngBounds(all.map((p) => [p.lat, p.lng] as [number, number])).pad(0.25), { maxZoom: 8, animate: false }));
    note();
  }, [note]);

  useEffect(() => {
    let gone = false;
    let off = () => {};
    const host = el.current;
    void import("leaflet").then((L) => {
      if (gone || !host || !frame.current || map.current) return;
      const m = createMap(L, host, tileUrl ? { url: tileUrl, attribution: tileCredit } : null, { center: [39.5, -98.35], zoom: 3, maxZoom: 12 });
      leaflet.current = L;
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      const moves = trackMoves(m, () => setMoved(true));
      auto.current = moves.auto;
      keys.current = pinKeyboard(m, () => auto.current, () => dots.current);
      const quiet = cooperate(m, frame.current, setHint);
      m.on("moveend", note);
      off = () => {
        moves.off();
        quiet();
        m.off("moveend", note);
        removeMap(L, m);
      };
      host.dataset.ready = "true";
      setMade((n) => n + 1);
    });
    return () => {
      gone = true;
      off();
      if (host) {
        delete host.dataset.ready;
        delete host.dataset.pins;
      }
      map.current = null;
      layer.current = null;
      leaflet.current = null;
      keys.current = null;
      dots.current = [];
      auto.current = (move) => move();
    };
  }, [tileUrl, tileCredit, note]);

  useEffect(() => {
    const L = leaflet.current;
    const group = layer.current;
    if (made === 0 || !L || !map.current || !group) return;
    const all = latest.current;
    group.clearLayers();
    dots.current = [];
    const most = all[0]?.visitors ?? 1;
    const drawn: { dot: SVGElement; order: number }[] = [];
    // The busiest last, so they lie on top.
    [...all].reverse().forEach((pin, back) => {
      const marker = L.circleMarker([pin.lat, pin.lng], { radius: radius(pin.visitors, most), color: "#ffffff", weight: 2, fillColor: "#e0522a", fillOpacity: 0.85 })
        .bindPopup(() => box(pin), { maxWidth: 260 })
        .bindTooltip(() => box(pin), { direction: "top", offset: [0, -8], opacity: 1 })
        .addTo(group);
      // The popup says what the tooltip says: the two are never open over each other.
      marker.on("popupopen", () => marker.closeTooltip()).on("tooltipopen", () => {
        if (marker.isPopupOpen()) queueMicrotask(() => marker.closeTooltip());
      });
      const dot = marker.getElement?.() as SVGElement | undefined;
      if (!dot) return;
      dot.setAttribute("role", "button");
      dot.setAttribute("aria-label", `${words(pin).join(": ")}. Press Enter for more; the arrow keys go to the next city.`);
      keys.current?.add(dot, marker, () => auto.current(() => marker.openPopup()));
      drawn.push({ dot, order: all.length - 1 - back });
    });
    // One tab stop for all the cities; the arrow keys go through them, the busiest first.
    dots.current = drawn.sort((a, b) => a.order - b.order).map((d) => d.dot);
    keys.current?.refresh();
    // Other days are another picture: the map fits to them, whatever was done to the last one.
    setMoved(false);
    fit();
    if (el.current) el.current.dataset.pins = String(all.length);
  }, [shape, made, fit]);

  return (
    <div ref={frame} className="flex min-w-0 flex-col gap-2" data-visit-map-frame data-moved={moved ? "true" : "false"}>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-xs text-ink-700" role="status" data-visit-map-status>
          {pins.length === 0 ? "No visits with a place in these days." : moved ? "The map stays where you put it." : "Showing every city. Drag or zoom, and the map stays where you put it."}
        </p>
        {moved && pins.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setMoved(false);
              fit();
            }}
            className="inline-flex min-h-9 items-center rounded-[8px] border border-ink-950 bg-ink-950 px-3 text-[13px] font-semibold text-white"
            data-visit-map-everyone
          >
            Show everyone
          </button>
        )}
      </div>
      {/* Its own stacking context: the map's layers stay under the page's header, and the hint over the map. */}
      <div className="relative isolate min-w-0">
        <div
          ref={el}
          className="h-[380px] w-full overflow-hidden rounded-[14px] border border-ink-200 bg-ink-100 sm:h-[460px]"
          data-visit-map
          role="region"
          aria-label="Map of where visitors came from. Drag to move it; double-click or use the plus and minus buttons to zoom. Tab reaches a city's pin, and the arrow keys go from pin to pin."
        />
        {hint && (
          <p className="pointer-events-none absolute inset-x-0 top-1/2 z-[1100] mx-auto w-fit max-w-[90%] -translate-y-1/2 rounded-[10px] bg-ink-950/90 px-4 py-2.5 text-center text-sm font-semibold text-white" role="status" data-visit-map-hint>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
