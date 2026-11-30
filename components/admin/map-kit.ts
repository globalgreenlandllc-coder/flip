/**
 * What the admin's two maps share (2026-11-30, the owner: "make mape movable interactive"): a map that moves like a
 * map inside a page that scrolls, and stays where the owner put it.
 *
 *   mouse      drag to move, double-click to zoom, the + and − buttons. The wheel zooms only with ⌘ or Ctrl held
 *              (a trackpad pinch arrives that way by itself); without it the page scrolls as it should, and the map
 *              says how to zoom. In full screen there is no page to scroll, and the wheel zooms.
 *   touch      one finger scrolls the page; two fingers move and zoom the map, and one finger on the map says so.
 *   keyboard   Leaflet's own on the map (arrows, + and −, once it has the focus); the pins are one tab stop, and the
 *              arrow keys go from pin to pin (pinKeyboard).
 *
 * Browser only: every function here is called from an effect, after Leaflet was loaded.
 */
import type * as LeafletNs from "leaflet";
import type { CircleMarker, Map as LeafletMap } from "leaflet";
import type { MapTiles } from "@/lib/map-tiles";

type L = typeof LeafletNs;

/** A phone or a tablet: the first pointer is a finger. */
export const coarsePointer = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
/** The person asked their device for less motion. */
export const reducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** "⌘" on a Mac, "Ctrl" elsewhere: the key that makes the wheel zoom. */
export function zoomKey(): string {
  const platform = typeof navigator === "undefined" ? "" : `${navigator.platform} ${navigator.userAgent}`;
  return /Mac|iPhone|iPad/i.test(platform) ? "⌘" : "Ctrl";
}

/**
 * The map. Smooth zooming is on, except for someone who asked for less motion: the page errors that once had it
 * switched off (leaving the page while a zoom was still under way, PR #9) are prevented where the map is removed
 * (removeMap). A drag ends where the finger left it (no glide): the glide is finished by Leaflet a frame later, on a
 * map that may be gone by then.
 */
export function createMap(L: L, el: HTMLElement, tiles: MapTiles | null, view: { center: [number, number]; zoom: number; maxZoom: number }): LeafletMap {
  const touch = coarsePointer();
  const smooth = !reducedMotion();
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
    zoomAnimation: smooth,
    fadeAnimation: false,
    markerZoomAnimation: smooth,
    attributionControl: true,
    worldCopyJump: true,
    minZoom: 2,
    maxZoom: view.maxZoom,
  }).setView(view.center, view.zoom);
  if (tiles) L.tileLayer(tiles.url, { attribution: tiles.attribution, maxZoom: view.maxZoom }).addTo(map);
  return map;
}

/**
 * Take the map away without the errors a zoom still under way leaves behind. Leaflet's remove() does not cancel:
 *
 *   the timer that finishes an eased zoom       it begins `if (!this._animatingZoom) return`: marked as finished here;
 *   the wheel's own timer (40 ms after a wheel) which zooms a map that is gone: cleared here;
 *   a pinch in flight                           its next frame and its listeners on the document: cancelled here.
 *
 * (The frame an eased zoom starts on is not held anywhere to cancel; it finds the map gone and does nothing.)
 */
export function removeMap(L: L, map: LeafletMap | null): void {
  if (!map) return;
  const inner = map as unknown as {
    _animatingZoom: boolean;
    scrollWheelZoom?: { _timer?: ReturnType<typeof setTimeout>; _delta?: number; _startTime?: number | null };
    touchZoom?: { _zooming?: boolean; _animRequest?: number; _onTouchMove?: (e: Event) => void; _onTouchEnd?: (e: Event) => void };
  };
  try {
    map.stop();
    const wheel = inner.scrollWheelZoom;
    if (wheel) {
      clearTimeout(wheel._timer);
      wheel._delta = 0;
      wheel._startTime = null;
    }
    const pinch = inner.touchZoom;
    if (pinch) {
      if (pinch._animRequest !== undefined) L.Util.cancelAnimFrame(pinch._animRequest);
      pinch._zooming = false;
      const page = document as unknown as HTMLElement;
      if (pinch._onTouchMove) L.DomEvent.off(page, "touchmove", pinch._onTouchMove, pinch);
      if (pinch._onTouchEnd) L.DomEvent.off(page, "touchend touchcancel", pinch._onTouchEnd, pinch);
    }
    inner._animatingZoom = false;
    map.remove();
  } catch {
    /* already gone */
  }
}

/** A zoom is easing right now: a move asked for in the middle of it is undone when it ends. */
export const zooming = (map: LeafletMap): boolean => Boolean((map as unknown as { _animatingZoom?: boolean })._animatingZoom);

/** A popup is open on the map: someone is reading it. */
export const reading = (map: LeafletMap): boolean => {
  const popup = (map as unknown as { _popup?: { isOpen?: () => boolean } })._popup;
  return Boolean(popup?.isOpen?.());
};

/**
 * Which moves are the owner's. Every move the page makes itself (fitting to the pins, going to a chosen person) is
 * run through `auto`, so it is not taken for his; so is the small move Leaflet makes to bring a popup into view when
 * a pin is pressed (it announces it with "autopanstart"). The first move that is neither is reported to `onUser`.
 */
export function trackMoves(map: LeafletMap, onUser: () => void): { auto: (move: () => void) => void; off: () => void } {
  let own = 0;
  let forPopup = false;
  const started = (e: { type: string }) => {
    if (own > 0) return;
    if (forPopup && e.type === "movestart") {
      forPopup = false;
      return;
    }
    onUser();
  };
  const popupMove = () => {
    forPopup = true;
  };
  const settled = () => {
    forPopup = false;
  };
  map.on("dragstart zoomstart movestart", started);
  map.on("autopanstart", popupMove);
  map.on("moveend", settled);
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
      map.off("autopanstart", popupMove);
      map.off("moveend", settled);
    },
  };
}

/**
 * The wheel and the fingers (see the top of the file), for what happens on the map itself: the strip of words and
 * buttons over it is not the map. `frame` is an element around the map's own: a wheel without ⌘ or Ctrl is stopped
 * there on its way down, so Leaflet never sees it and the page scrolls. `say`: the hint to show for a moment, or null
 * to take it away. `free`: the map has the window to itself (full screen), so the wheel and one finger are the map's.
 */
export function cooperate(map: LeafletMap, frame: HTMLElement, say: (hint: string | null) => void, free: () => boolean = () => false): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const box = map.getContainer();
  const onMap = (e: Event) => e.target instanceof Node && box.contains(e.target);
  const hint = (text: string) => {
    say(text);
    clearTimeout(timer);
    timer = setTimeout(() => say(null), 1_800);
  };
  const onWheel = (e: WheelEvent) => {
    if (!onMap(e)) return;
    if (e.ctrlKey || e.metaKey || free()) {
      say(null);
      return;
    }
    // Not for the map: it goes no further down, and the page scrolls.
    e.stopPropagation();
    hint(`Hold ${zoomKey()} and scroll to zoom the map`);
  };
  // Two fingers are the map's: the page must not scroll or zoom under them. One finger is the page's.
  const onTouch = (e: TouchEvent) => {
    if (!onMap(e)) return;
    if (e.touches.length >= 2) {
      if (e.cancelable) e.preventDefault();
      say(null);
    } else if (e.type === "touchmove" && !free()) {
      hint("Use two fingers to move the map");
    }
  };
  frame.addEventListener("wheel", onWheel, { capture: true, passive: true });
  frame.addEventListener("touchstart", onTouch, { passive: false });
  frame.addEventListener("touchmove", onTouch, { passive: false });
  // A click on the map itself (not on a button beside it, nor on a pin, which keeps its own focus) gives the map the
  // focus, so the arrow keys and + / − move it.
  const onClick = (e: MouseEvent) => {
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

/**
 * The keyboard on a map's pins. They are one tab stop, however many there are: Tab reaches the pin last visited (the
 * first, to begin with), and the arrow keys, Home and End go from pin to pin in the order given. A pin that takes the
 * focus says who it is (its tooltip), and when it lies outside the view the map goes to it, as a move of the page's
 * own (`auto`), so it is never taken for the owner's. Enter or Space opens it (`enter`).
 */
export function pinKeyboard(map: LeafletMap, auto: () => (move: () => void) => void, inOrder: () => SVGElement[]) {
  const pins = new WeakMap<Element, { marker: CircleMarker; enter: () => void }>();
  let current: Element | null = null;
  const refresh = () => {
    const all = inOrder();
    if (!current || !all.includes(current as SVGElement)) current = all[0] ?? null;
    for (const el of all) el.setAttribute("tabindex", el === current ? "0" : "-1");
  };
  const reveal = (el: Element) => {
    const pin = pins.get(el);
    if (!pin) return;
    const at = pin.marker.getLatLng();
    if (!map.getBounds().contains(at)) auto()(() => map.panTo(at, { animate: false }));
  };
  const add = (el: SVGElement, marker: CircleMarker, enter: () => void) => {
    const known = pins.has(el);
    pins.set(el, { marker, enter });
    if (known) return;
    el.addEventListener("focus", () => {
      current = el;
      refresh();
      reveal(el);
      marker.openTooltip();
    });
    el.addEventListener("blur", () => marker.closeTooltip());
    el.addEventListener("keydown", (ev) => {
      const arrow = ev.key === "ArrowRight" || ev.key === "ArrowDown" || ev.key === "ArrowLeft" || ev.key === "ArrowUp";
      if (arrow || ev.key === "Home" || ev.key === "End") {
        // These keys are the pins' here: they neither scroll the page nor move the map.
        ev.preventDefault();
        ev.stopPropagation();
        const all = inOrder();
        const i = all.indexOf(el);
        const to = ev.key === "Home" ? all[0] : ev.key === "End" ? all[all.length - 1] : ev.key === "ArrowRight" || ev.key === "ArrowDown" ? all[i + 1] : all[i - 1];
        to?.focus({ preventScroll: true });
        return;
      }
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      ev.stopPropagation();
      pins.get(el)?.enter();
    });
  };
  return { add, refresh };
}

export { spreadOffset } from "@/lib/admin/map-spread";
