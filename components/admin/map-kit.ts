/**
 * What the admin's two maps share (2026-11-30, the owner: "make mape movable interactive"): a map that moves like a
 * map inside a page that scrolls, and stays where the owner put it.
 *
 *   mouse      drag to move, double-click to zoom, the + and − buttons. The wheel zooms only with ⌘ or Ctrl held
 *              (a trackpad pinch arrives that way by itself); without it the page scrolls as it should, and the map
 *              says how to zoom.
 *   touch      one finger scrolls the page; two fingers move and zoom the map, and one finger on the map says so.
 *   keyboard   Leaflet's own: arrows, + and −, once the map has the focus.
 *
 * Browser only: every function here is called from an effect, after Leaflet was loaded.
 */
import type * as LeafletNs from "leaflet";
import type { Map as LeafletMap } from "leaflet";
import type { MapTiles } from "@/lib/map-tiles";

type L = typeof LeafletNs;

/** A phone or a tablet: the first pointer is a finger. */
export const coarsePointer = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** "⌘" on a Mac, "Ctrl" elsewhere: the key that makes the wheel zoom. */
export function zoomKey(): string {
  const platform = typeof navigator === "undefined" ? "" : `${navigator.platform} ${navigator.userAgent}`;
  return /Mac|iPhone|iPad/i.test(platform) ? "⌘" : "Ctrl";
}

/**
 * The map. Smooth zooming is on: the page error that once had it switched off (leaving the page while a zoom was
 * still easing, PR #9) is prevented where the map is removed (removeMap). A drag ends where the finger left it (no
 * glide): the glide is finished by Leaflet a frame later, on a map that may be gone by then.
 */
export function createMap(L: L, el: HTMLElement, tiles: MapTiles | null, view: { center: [number, number]; zoom: number; maxZoom: number }): LeafletMap {
  const touch = coarsePointer();
  const map = L.map(el, {
    // Leaflet's own wheel handler stays on; `cooperate` lets a wheel through to it only with ⌘ or Ctrl held.
    scrollWheelZoom: true,
    // On a phone one finger belongs to the page: the map moves with two (Leaflet's pinch moves it as well as zooming).
    dragging: !touch,
    touchZoom: true,
    doubleClickZoom: true,
    boxZoom: true,
    keyboard: true,
    inertia: false,
    zoomAnimation: true,
    fadeAnimation: false,
    markerZoomAnimation: true,
    attributionControl: true,
    worldCopyJump: true,
    minZoom: 2,
    maxZoom: view.maxZoom,
  }).setView(view.center, view.zoom);
  if (tiles) L.tileLayer(tiles.url, { attribution: tiles.attribution, maxZoom: view.maxZoom }).addTo(map);
  return map;
}

/**
 * Take the map away without the error a zoom still easing leaves behind: Leaflet's remove() does not cancel the timer
 * that finishes a zoom, and that timer then reads a map that is gone. Marking the zoom as finished first makes the
 * timer do nothing (it begins `if (!this._animatingZoom) return`).
 */
export function removeMap(map: LeafletMap | null): void {
  if (!map) return;
  try {
    map.stop();
    (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
    map.remove();
  } catch {
    /* already gone */
  }
}

/**
 * Which moves are the owner's. Every move the page makes itself (fitting to the pins, going to a chosen person) is
 * run through `auto`, so it is not taken for his; the first move that is not is reported to `onUser`.
 */
export function trackMoves(map: LeafletMap, onUser: () => void): { auto: (move: () => void) => void; off: () => void } {
  let own = 0;
  const started = () => {
    if (own === 0) onUser();
  };
  map.on("dragstart zoomstart movestart", started);
  return {
    auto(move) {
      own++;
      try {
        move();
      } finally {
        own--;
      }
    },
    off() {
      map.off("dragstart zoomstart movestart", started);
    },
  };
}

/**
 * The wheel and the fingers (see the top of the file). `frame` is an element around the map's own: a wheel without ⌘
 * or Ctrl is stopped there on its way down, so Leaflet never sees it and the page scrolls. `say`: the hint to show
 * for a moment, or null to take it away.
 */
export function cooperate(map: LeafletMap, frame: HTMLElement, say: (hint: string | null) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hint = (text: string) => {
    say(text);
    clearTimeout(timer);
    timer = setTimeout(() => say(null), 1_800);
  };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      say(null);
      return;
    }
    // Not for the map: it goes no further down, and the page scrolls.
    e.stopPropagation();
    hint(`Hold ${zoomKey()} and scroll to zoom the map`);
  };
  // Two fingers are the map's: the page must not scroll or zoom under them. One finger is the page's.
  const onTouch = (e: TouchEvent) => {
    if (e.touches.length >= 2) {
      if (e.cancelable) e.preventDefault();
      say(null);
    } else if (e.type === "touchmove") {
      hint("Use two fingers to move the map");
    }
  };
  frame.addEventListener("wheel", onWheel, { capture: true, passive: true });
  frame.addEventListener("touchstart", onTouch, { passive: false });
  frame.addEventListener("touchmove", onTouch, { passive: false });
  // A click on the map itself (not on a button beside it, nor on a pin, which keeps its own focus) gives the map the
  // focus, so the arrow keys and + / − move it.
  const onClick = (e: MouseEvent) => {
    const box = map.getContainer();
    const on = e.target as Element | null;
    if (!on || !box.contains(on)) return;
    const own = on.closest("[tabindex], a, button");
    if (own && own !== box) return;
    box.focus({ preventScroll: true });
  };
  frame.addEventListener("click", onClick);
  return () => {
    clearTimeout(timer);
    frame.removeEventListener("wheel", onWheel, { capture: true });
    frame.removeEventListener("touchstart", onTouch);
    frame.removeEventListener("touchmove", onTouch);
    frame.removeEventListener("click", onClick);
  };
}

/** The map's place, for the page to say and the walks to read: "47.6062,-122.3321" and the zoom. */
export function whereIs(map: LeafletMap): { center: string; zoom: string } {
  const c = map.getCenter();
  return { center: `${c.lat.toFixed(4)},${c.lng.toFixed(4)}`, zoom: String(map.getZoom()) };
}

export { spreadOffset } from "@/lib/admin/map-spread";
