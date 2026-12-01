"use client";

/**
 * THE TRAFFIC MAP (2026-11-30, the owner: "want same map in admin like JobFlex has for traffic stats"). JobFlex's live
 * map, brought over in RenoFlip's look in place of the street map: the world in the Natural Earth projection with its
 * rounded outline, ocean and grid; the countries (a finer layer once zoomed in) and the US states, each shaded by how
 * many visitors it has. The map files are drawn once from Natural Earth and us-atlas (public/maps) and are fetched
 * from this site only, by this page only: no map service, no key, nothing sent to anyone.
 *
 * A pin per visitor at their town, in the colour of how far they got (the list's colours), a violet ring for one who
 * came from an ad, a pulse while they are on the site. Pins that would overlap at this zoom gather into one numbered
 * bubble; pressing it zooms to them. A US state with a visitor in it lights up red or blue, how it voted for president
 * in 2024 (the half-circle button turns that off). Scroll, pinch, drag, double-click and the buttons move the map;
 * pointing names what is under the pointer; pressing a pin, or a row of the list under the map, opens who it is on a
 * card. The keyboard reaches the pins too: one tab stop, the arrow keys between them, Enter opens.
 *
 * It fits itself to the visitors when it opens and when the time or the filter changes, and follows new visitors
 * until the owner moves it; after that a refresh never moves it, and the ◎ button shows everyone again (the rule the
 * owner asked of the street map on 2026-11-30). Opening a visitor's card brings their town into view and is not
 * moving the map: closed, the map shows everyone again by itself.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AREA_TIME_ZONE } from "@/lib/area";
import { AD_RING, STAGES, STAGE_COLOR, STAGE_LABEL, type MapPin } from "@/lib/admin/traffic-shared";
import { PARTY_LABEL, partyOf } from "@/lib/admin/us-politics";
import { MOST_ZOOM, boxView, clampView, fanOut, gather, naturalEarth, placesOf, placesView, sameView, tally, usBox, zoomOf, zoomView, type Shape, type View, type WorldFile } from "@/lib/admin/world-map";
import s from "./world-map.module.css";

/** Pins closer than this on the screen gather into one bubble. */
const CLUSTER_PX = 34;

const files = new Map<string, Promise<unknown>>();
const load = <T,>(name: string) => {
  if (!files.has(name)) {
    const file = fetch(`/maps/${name}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(name))));
    // A failed read is not kept: the next mount asks again.
    file.catch(() => files.delete(name));
    files.set(name, file);
  }
  return files.get(name) as Promise<T>;
};

const regionNames = typeof Intl !== "undefined" ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
function countryName(cc: string | null): string {
  if (!cc) return "Unknown country";
  try {
    return regionNames?.of(cc) ?? cc;
  } catch {
    return cc;
  }
}
const flag = (cc: string | null) => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🌐");
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** "7 min ago", from the data's own time (the same on every refresh's picture). */
function ago(iso: string, at: string): string {
  const min = Math.max(0, Math.round((Date.parse(at) - Date.parse(iso)) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: AREA_TIME_ZONE });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: AREA_TIME_ZONE });
const since = (iso: string, at: string) => (dayOf(iso) === dayOf(at) ? clock(iso) : `${dayOf(iso)}, ${clock(iso)}`);
const deviceLine = (p: MapPin) => [p.device ? p.device[0].toUpperCase() + p.device.slice(1) : null, p.browser].filter(Boolean).join(" · ") || "Device not known";

/** A map pin, its tip at 0,0 and its head centred 15 above it. */
const PIN = "M0 0C-1.6-5-8-9.4-8-15A8 8 0 1 1 8-15C8-9.4 1.6-5 0 0Z";
/** The pin as the key under the map draws it. */
const PinIcon = ({ colour }: { colour: string }) => (
  <svg viewBox="-11 -27 22 30" aria-hidden="true">
    <path d={PIN} fill="none" stroke="var(--wm-ink)" strokeWidth={4.4} strokeLinejoin="round" opacity={0.9} />
    <path d={PIN} fill={colour} stroke="#fff" strokeWidth={1.9} />
    <circle cx={0} cy={-15} r={3} fill="#fff" />
  </svg>
);
/** A pulse on the red-and-blue map: an ink ring, which reads on either colour. */
const RING = { fill: "none", stroke: "var(--wm-ink)", strokeWidth: 1.6, vectorEffect: "non-scaling-stroke" } as const;

const FullIcon = ({ out }: { out: boolean }) => (
  <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {out ? <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
  </svg>
);

/**
 * The world: ocean, grid, countries and the US states — red and blue by the 2024 vote while that switch is on, else
 * (zoomed in over North America) shaded by visitors. Drawn again only when the shapes, the counts or the switch change:
 * a refresh or a zoom step does not touch the country paths, whose lines keep their width at any zoom.
 */
const MapBase = memo(function MapBase({ map, shapes, states, party, lit, outlines, perCountry, perState }: { map: WorldFile; shapes: Shape[]; states: Shape[] | null; party: boolean; lit: Set<string>; outlines: boolean; perCountry: Map<string, number>; perState: Map<string, number> }) {
  const mostCountry = Math.max(1, ...perCountry.values());
  const mostState = Math.max(1, ...perState.values());
  const wash = (n: number, most: number) => `color-mix(in oklab, var(--wm-ink) ${Math.round(12 + 24 * (n / most))}%, var(--wm-land))`;
  return (
    <>
      <path d={map.sphere} className={s.ocean} />
      <path d={map.graticule} fill="none" className={s.grid} strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
      <g>
        {shapes.map((c, i) => {
          const n = c.c ? perCountry.get(c.c) ?? 0 : 0;
          // With the states drawn, they carry the shading and the country itself stays plain.
          const plain = !n || (states && c.c === "US");
          return <path key={`${c.c ?? c.n}-${i}`} d={c.d} data-country={c.c ?? undefined} data-tip={`${c.n}${n ? ` · ${plural(n, "visitor", "visitors")}` : ""}`} className={s.land} style={plain ? undefined : { fill: wash(n, mostCountry) }} strokeWidth={0.8} vectorEffect="non-scaling-stroke" />;
        })}
      </g>
      {states && (
        <g>
          {states.map((x) => {
            const n = perState.get(x.r ?? "") ?? 0;
            // A state lights up in the colour of its 2024 vote only while a visitor is in it; the rest keep their colour,
            // in tints pale enough that every pin reads on them.
            const p = party && lit.has(x.r ?? "") ? partyOf(x.r) : null;
            // Away from the US close-up only the lit states are drawn: no borders, no shading.
            if (!p && !outlines) return null;
            const tip = `${x.n}${p ? ` · ${PARTY_LABEL[p]} in 2024` : ""}${n ? ` · ${plural(n, "visitor", "visitors")}` : ""}`;
            return <path key={x.r} d={x.d} data-state={x.r} data-tip={tip} data-party={p ?? undefined} className={p === "D" ? s.stateDem : p === "R" ? s.stateRep : s.state} style={!p && n ? { fill: wash(n, mostState) } : undefined} strokeWidth={0.5} vectorEffect="non-scaling-stroke" />;
          })}
        </g>
      )}
    </>
  );
});

export const WorldMap = memo(function WorldMap({
  pins,
  names,
  selected,
  onSelect,
  fitKey,
  at,
  prospects,
  unplaced,
}: {
  pins: MapPin[];
  /** Who each signed-in visitor is (the list's names; nobody else has one). */
  names: ReadonlyMap<string, string>;
  selected: string | null;
  onSelect: (visitor: string | null) => void;
  /** The time and the filter the pins are for: when it changes, the map shows everyone again. */
  fitKey: string;
  /** The data's own time, for "left 7 min ago". */
  at: string;
  prospects: boolean;
  /** Visitors in this time without a known place: counted above, not on the map. */
  unplaced: number;
}) {
  const [map, setMap] = useState<WorldFile | null>(null);
  const [fine, setFine] = useState<Shape[] | null>(null);
  const [states, setStates] = useState<Shape[] | null>(null);
  /** The US states in red and blue: on until turned off, as on JobFlex. */
  const [party, setParty] = useState(true);
  const [help, setHelp] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  /** The owner moved the map: it stays where he put it until the time or the filter changes, or ◎ is pressed. */
  const [moved, setMoved] = useState(false);
  const [movedKey, setMovedKey] = useState(fitKey);
  if (movedKey !== fitKey) {
    // Another time or filter: the map shows everyone again (also when going back to one it was moved on before).
    setMovedKey(fitKey);
    setMoved(false);
  }
  /** The map's width on the screen, in CSS pixels: pins, bubbles and labels keep one size on any screen. */
  const [px, setPx] = useState<number | null>(null);
  /** The pin or bubble that takes the Tab (one stop for all of them; the arrow keys go between them). */
  const [rove, setRove] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null);
  const viewRef = useRef<View | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const flight = useRef<number | null>(null);
  const pinsRef = useRef(pins);
  /** The town the map last flew to for an open card. */
  const flownFor = useRef<string | null>(null);

  useEffect(() => {
    pinsRef.current = pins;
  }, [pins]);

  // The world, and the first picture: everyone on the map, else the lower 48.
  useEffect(() => {
    let gone = false;
    load<WorldFile>("world-110m.json")
      .then((m) => {
        if (gone) return;
        const whole: View = { x: m.view[0], y: m.view[1], w: m.view[2], h: m.view[3] };
        const project = (lon: number, lat: number) => naturalEarth(lon, lat, m.scale, m.translate);
        const first = clampView(placesView(placesOf(pinsRef.current, project), whole) ?? boxView(...usBox(project), whole), whole);
        viewRef.current = first;
        setMap(m);
        setView(first);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, []);

  const full = useMemo<View | null>(() => (map ? { x: map.view[0], y: map.view[1], w: map.view[2], h: map.view[3] } : null), [map]);
  const project = useCallback((lon: number, lat: number): [number, number] => (map ? naturalEarth(lon, lat, map.scale, map.translate) : [0, 0]), [map]);
  const us = useMemo(() => (map ? usBox(project) : null), [map, project]);

  const apply = useCallback(
    (v: View) => {
      if (!full) return;
      const c = clampView(v, full);
      viewRef.current = c;
      setView(c);
    },
    [full],
  );
  const flyTo = useCallback(
    (target: View) => {
      const from = viewRef.current;
      if (!from || !full) return;
      const to = clampView(target, full);
      if (flight.current) cancelAnimationFrame(flight.current);
      const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const start = performance.now();
      const step = (t: number) => {
        const k = still ? 1 : Math.min(1, (t - start) / 500);
        const e = 1 - (1 - k) ** 3;
        apply({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e });
        flight.current = k < 1 ? requestAnimationFrame(step) : null;
      };
      flight.current = requestAnimationFrame(step);
    },
    [apply, full],
  );
  /** A move of the owner's stops the page's own flight, which would otherwise draw over it for up to half a second. */
  const stopFlight = useCallback(() => {
    if (flight.current) cancelAnimationFrame(flight.current);
    flight.current = null;
  }, []);
  useEffect(() => stopFlight, [stopFlight]);
  /** The owner moved the map: a refresh leaves it where it is from now on, until the time or the filter changes. */
  const byOwner = useCallback(() => setMoved(true), []);
  const zoomAround = useCallback(
    (cx: number, cy: number, factor: number) => {
      const v = viewRef.current;
      if (!v || !full) return;
      stopFlight();
      // The factor is held to the zoom's limits first, so a step past them does not slide the map.
      const w = Math.min(full.w, Math.max(full.w / MOST_ZOOM, v.w * factor));
      apply(zoomView(v, cx, cy, w / v.w));
    },
    [apply, full, stopFlight],
  );
  const toMap = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current!;
    return { x: v.x + ((clientX - r.left) / r.width) * v.w, y: v.y + ((clientY - r.top) / r.height) * v.h };
  };

  /* FULL SCREEN: the map alone, over the whole window. The box goes fixed over everything and the drawing keeps its
     own proportions inside it (measured, so the pointer maths stay exact). Where the browser has an element full-screen
     mode (not on an iPhone) it is asked for too; the button, Esc or leaving the browser's mode bring the page back. */
  const openWide = () => {
    setWide(true);
    boxRef.current?.requestFullscreen?.().catch(() => undefined);
  };
  const closeWide = useCallback(() => {
    setWide(false);
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!wide) return;
    const box = boxRef.current;
    const measure = () => {
      if (!box || !full) return;
      const w = Math.min(box.clientWidth, (box.clientHeight * full.w) / full.h);
      setFit({ w, h: (w * full.h) / full.w });
    };
    const first = requestAnimationFrame(measure);
    const watch = box && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (watch && box) watch.observe(box);
    else window.addEventListener("resize", measure);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeWide();
    };
    const onMode = () => {
      if (!document.fullscreenElement) setWide(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onMode);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(first);
      watch?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onMode);
      document.body.style.overflow = overflow;
    };
  }, [wide, full, closeWide]);

  // Zoomed in: the finer countries, and over North America the states.
  const zoom = full && view ? zoomOf(view, full) : 1;
  const overUS = Boolean(view && us && view.x < us[2] && view.x + view.w > us[0] && view.y < us[3] && view.y + view.h > us[1]);
  const detailed = zoom >= 1.8;
  useEffect(() => {
    if (detailed && !fine) void load<{ countries: Shape[] }>("world-50m.json").then((m) => setFine(m.countries)).catch(() => undefined);
  }, [detailed, fine]);
  useEffect(() => {
    if ((party || (detailed && overUS)) && !states) void load<{ states: Shape[] }>("us-states.json").then((m) => setStates(m.states)).catch(() => undefined);
  }, [party, detailed, overUS, states]);

  // Scroll and trackpad pinch zoom about the pointer (a listener of its own, so the page does not scroll instead).
  const ready = Boolean(view);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !ready) return;
    const onWheel = (e: WheelEvent) => {
      // A sideways swipe on a trackpad is not a zoom, and does not count as moving the map.
      if (!e.ctrlKey && Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      setTip(null);
      byOwner();
      const r = svg.getBoundingClientRect();
      const v = viewRef.current!;
      const px = v.x + ((e.clientX - r.left) / r.width) * v.w;
      const py = v.y + ((e.clientY - r.top) / r.height) * v.h;
      zoomAround(px, py, Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [ready, zoomAround, byOwner]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !ready || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setPx(svg.getBoundingClientRect().width || null));
    watch.observe(svg);
    return () => watch.disconnect();
  }, [ready]);

  const places = useMemo(() => (map ? placesOf(pins, project) : []), [map, pins, project]);
  /** The map's units in one screen pixel: pins, bubbles, rings and labels are drawn this many units to the pixel. */
  const k = view && full ? view.w / (px ?? full.w) : 1;
  // Places that would overlap at this zoom gather into a numbered bubble: a grid in screen space, its scale stepped in
  // half-octaves so a zoom animation does not regroup on every frame.
  const kStep = 2 ** (Math.round(Math.log2(k) * 2) / 2);
  // The chosen visitor's town is never inside a bubble: its pins stand on their own, under the card.
  const open = places.find((p) => p.pins.some((v) => v.visitor === selected)) ?? null;
  const openKey = open?.key ?? null;
  const gathered = gather(
    places.filter((p) => p.key !== openKey),
    CLUSTER_PX * kStep,
  );
  const clusters = gathered.clusters;
  const loose = open ? [...gathered.loose, open] : gathered.loose;
  // Every visitor outside a bubble has a pin: at their town, in a ring when several share it, drawn north to south
  // (a pin further south stands in front).
  const drawn = loose.flatMap((p) => p.pins.map((v, i) => ({ v, x: p.x, y: p.y, d: fanOut(i, p.pins.length) }))).sort((a, b) => a.y + a.d[1] - (b.y + b.d[1]));
  const { perCountry, perState, lit } = useMemo(() => tally(pins), [pins]);

  // Show everyone by itself: when the map opens, when the time or the filter changes, and as visitors come and go —
  // until the owner moves it. Not while a visitor's card is showing (that brings their town into view instead); a
  // choice the map cannot show (a visitor gone from it, or not on it) does not hold it still.
  useEffect(() => {
    if (!full || !us || moved || openKey) return;
    const target = clampView(placesView(places, full) ?? boxView(...us, full), full);
    const now = viewRef.current;
    if (now && !sameView(now, target)) flyTo(target);
  }, [full, us, moved, openKey, places, flyTo]);

  // Choosing someone (here or in the list) brings their place into view once, left of the card, zoomed in far enough
  // that the nearest other town with a visitor stands apart from it (Seattle and Tacoma need about 35 times). A refresh
  // while the card is open does not fly again: the owner may have moved the map since.
  const openX = open?.x ?? 0;
  const openY = open?.y ?? 0;
  const nearest = openKey ? Math.min(Infinity, ...places.filter((p) => p.key !== openKey).map((p) => Math.hypot(p.x - openX, p.y - openY))) : Infinity;
  useEffect(() => {
    if (!openKey) {
      flownFor.current = null;
      return;
    }
    if (flownFor.current === openKey || !full || !viewRef.current) return;
    flownFor.current = openKey;
    const v = viewRef.current;
    const width = svgRef.current?.getBoundingClientRect().width || 800;
    const w = Math.max(full.w / MOST_ZOOM, Math.min(v.w, full.w / 6, (nearest * width) / (CLUSTER_PX * 1.5)));
    const inside = openX > v.x + v.w * 0.08 && openX < v.x + v.w * 0.55 && openY > v.y + v.h * 0.1 && openY < v.y + v.h * 0.9;
    if (!inside || v.w > w * 1.01) flyTo({ x: openX - w * 0.3, y: openY - (w * full.h) / full.w / 2, w, h: (w * full.h) / full.w });
  }, [openKey, openX, openY, nearest, full, flyTo]);

  const flyToBox = (x0: number, y0: number, x1: number, y1: number) => {
    if (full) flyTo(boxView(x0, y0, x1, y1, full));
  };
  /** ◎: everyone again, and the map follows the visitors again by itself. */
  const showEveryone = () => {
    if (!full || !us) return;
    setMoved(false);
    flyTo(placesView(places, full) ?? boxView(...us, full));
  };
  /** A place chip: its outline when the map has a compact one, else the pins there. */
  const flyToShape = (selector: string | null, here: typeof places, box?: [number, number, number, number]) => {
    if (!full) return;
    const el = selector ? svgRef.current?.querySelector<SVGGraphicsElement>(selector) : null;
    const b = box ? { x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] } : el?.getBBox();
    // An outline that reaches far (across the 180° line, or overseas like France's and the Netherlands') would show
    // mostly sea: the visitors there are framed instead.
    const target = box || (b && b.width < full.w / 8) ? boxView(b!.x, b!.y, b!.x + b!.width, b!.y + b!.height, full) : placesView(here, full);
    if (!target) return;
    byOwner();
    flyTo(target);
  };
  const flyToCountry = (cc: string) => flyToShape(/^[A-Z]{2}$/.test(cc) ? `[data-country="${cc}"]` : null, places.filter((p) => p.pins.some((v) => v.country === cc)), cc === "US" && us ? us : undefined);
  const flyToState = (code: string) => flyToShape(/^[A-Z]{2}$/.test(code) ? `[data-state="${code}"]` : null, places.filter((p) => p.pins.some((v) => v.country === "US" && v.region === code)));

  // Dragging moves the map; two fingers pinch. A press and release on a pin or a bubble without dragging opens it.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean; pinch?: number; visitor: string | null; cluster: string | null } | null>(null);
  const zoomToCluster = (key: string) => {
    const c = clusters.find((x) => x.key === key);
    if (!c) return;
    byOwner();
    flyToBox(c.box[0] - 10, c.box[1] - 10, c.box[2] + 10, c.box[3] + 10);
  };
  const choose = (visitor: string) => onSelect(visitor === selected ? null : visitor);
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // The mouse's other buttons (and Ctrl-click, the Mac's right click) open the browser's menu, not a pin.
    if (e.pointerType === "mouse" && (e.button !== 0 || e.ctrlKey)) return;
    // A first finger (or the mouse) starts afresh: a finger whose lift never reached the map is forgotten.
    if (e.isPrimary) pointers.current.clear();
    // A finger is held by the map from its first touch: the shape under it may be redrawn during a pinch (the finer
    // countries, the states, pins turning into bubbles), and its moves and lift must still come here.
    if (e.pointerType !== "mouse") svgRef.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const target = e.target as Element;
    const visitor = target.closest?.("[data-visitor]")?.getAttribute("data-visitor") ?? null;
    const cluster = target.closest?.("[data-cluster]")?.getAttribute("data-cluster") ?? null;
    drag.current = { x: e.clientX, y: e.clientY, view: viewRef.current!, moved: false, pinch: pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : undefined, visitor: pts.length === 1 ? visitor : null, cluster: pts.length === 1 ? cluster : null };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    // What is under the pointer, named at once.
    if (!drag.current?.moved && boxRef.current && e.pointerType === "mouse") {
      const text = (e.target as Element).closest?.("[data-tip]")?.getAttribute("data-tip") ?? null;
      const r = boxRef.current.getBoundingClientRect();
      setTip(text ? { text, x: e.clientX - r.left, y: e.clientY - r.top } : null);
    }
    const d = drag.current;
    if (!d || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && d.pinch) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = toMap((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
      zoomAround(mid.x, mid.y, d.pinch / dist);
      d.pinch = dist;
      d.moved = true;
      byOwner();
      return;
    }
    const r = svgRef.current!.getBoundingClientRect();
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    // A finger wobbles more than a mouse: a tap that moves a few pixels is still a tap.
    if (!d.moved && Math.abs(dx) + Math.abs(dy) > (e.pointerType === "mouse" ? 3 : 10)) {
      // A drag: it stops the page's own flight (a tap does not) and moves the map from where it is now.
      stopFlight();
      Object.assign(d, { moved: true, x: e.clientX, y: e.clientY, view: viewRef.current! });
      setTip(null);
      byOwner();
      svgRef.current?.setPointerCapture(e.pointerId);
      return;
    }
    if (!d.moved) return;
    apply({ ...d.view, x: d.view.x - (dx / r.width) * d.view.w, y: d.view.y - (dy / r.height) * d.view.h });
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (pointers.current.size === 1 && d) {
      // A pinch with one finger lifted goes on as a drag from where the map is now, not from where the pinch began.
      const [rest] = [...pointers.current.values()];
      drag.current = { x: rest.x, y: rest.y, view: viewRef.current!, moved: true, visitor: null, cluster: null };
      return;
    }
    if (pointers.current.size > 0) return;
    drag.current = null;
    if (!d || d.moved || e.type === "pointercancel") return;
    if (d.visitor) choose(d.visitor);
    else if (d.cluster) zoomToCluster(d.cluster);
  };

  const stateName = (code: string) => states?.find((x) => x.r === code)?.n ?? code;
  const placeName = (v: MapPin) => `${v.city || countryName(v.country)}${v.country === "US" && v.region ? `, ${stateName(v.region)}` : ""}`;
  /** The card's title: the town, its state in the US, the country ("Tacoma, Washington, United States"). */
  const fullPlace = (v: MapPin) => [v.city, v.country === "US" && v.region ? stateName(v.region) : null, countryName(v.country)].filter(Boolean).join(", ");
  const whoOf = (v: MapPin) => names.get(v.visitor) ?? null;
  const pinWords = (v: MapPin) => {
    const who = whoOf(v);
    return `${who ? `${who} · ` : ""}${placeName(v)} · ${STAGE_LABEL[v.stage]} · from ${v.source}${v.ad ? " (an ad)" : ""}${v.now ? " · on the site now" : ""}`;
  };

  // The keyboard: the pins, newest first, then the bubbles; one of them takes the Tab.
  const keys = [
    ...[...drawn].sort((a, b) => b.v.lastAt.localeCompare(a.v.lastAt) || a.v.visitor.localeCompare(b.v.visitor)).map((p) => `v:${p.v.visitor}`),
    ...clusters.map((c) => `c:${c.key}`),
  ];
  // The Tab stop: the one last reached, else the newest pin (or bubble) the map shows now.
  const shows = (x: number, y: number) => Boolean(view && x > view.x && x < view.x + view.w && y > view.y && y < view.y + view.h);
  const inView = new Set([...drawn.filter((p) => shows(p.x, p.y)).map((p) => `v:${p.v.visitor}`), ...clusters.filter((c) => shows(c.x, c.y)).map((c) => `c:${c.key}`)]);
  // A pin focused before and now out of view (the map was moved since) gives the stop to one in view.
  const stop = rove && inView.has(rove) ? rove : keys.find((key) => inView.has(key)) ?? (rove && keys.includes(rove) ? rove : keys[0] ?? null);
  const focusKey = (key: string) => {
    const [kind, id] = [key.slice(0, 1), key.slice(2)];
    const el = svgRef.current?.querySelector<SVGGElement>(kind === "v" ? `[data-visitor="${CSS.escape(id)}"]` : `[data-cluster="${CSS.escape(id)}"]`);
    setRove(key);
    // Not scrolled to by the page: the map brings a pin out of view into it (onFocus).
    el?.focus({ preventScroll: true });
  };
  const onKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    const el = (e.target as Element).closest?.("[data-key]");
    const key = el?.getAttribute("data-key");
    if (!key) return;
    const i = keys.indexOf(key);
    const go = (j: number) => {
      e.preventDefault();
      focusKey(keys[(j + keys.length) % keys.length]);
    };
    if (e.key === "ArrowRight" || e.key === "ArrowDown") return go(i + 1);
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") return go(i - 1);
    if (e.key === "Home") return go(0);
    if (e.key === "End") return go(keys.length - 1);
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (key.startsWith("v:")) choose(key.slice(2));
      else {
        // The bubble opens into pins and is gone: the focus stays on the map, and Tab goes on to the pins.
        zoomToCluster(key.slice(2));
        svgRef.current?.focus({ preventScroll: true });
      }
    }
  };
  const onFocus = (e: React.FocusEvent<SVGSVGElement>) => {
    const el = (e.target as Element).closest?.("[data-key]");
    const key = el?.getAttribute("data-key");
    if (!el || !key || !boxRef.current || !svgRef.current) return;
    setRove(key);
    const r = boxRef.current.getBoundingClientRect();
    // The drawing's own rectangle (in full screen, or with a card under it on a phone, the box is larger).
    const area = svgRef.current.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const cx = b.left + b.width / 2;
    const cy = b.top + b.height / 2;
    // A pin reached with the keyboard outside the view: the map goes to it (the owner's own move).
    if (cx < area.left || cx > area.right || cy < area.top || cy > area.bottom) {
      const at = toMap(cx, cy);
      const v = viewRef.current!;
      byOwner();
      flyTo({ ...v, x: at.x - v.w / 2, y: at.y - v.h / 2 });
      setTip(null);
      return;
    }
    const text = el.getAttribute("data-tip");
    setTip(text ? { text, x: cx - r.left, y: b.top - r.top - 8 } : null);
  };

  const kinds = STAGES.map((stage) => [stage, pins.filter((p) => p.stage === stage).length] as const);
  const fromAds = pins.filter((p) => p.ad).length;
  const onNow = pins.filter((p) => p.now).length;
  const signedUp = pins.filter((p) => p.stage === "signed-up").length;
  // Where they are, at the grain that says something: the states when everyone on the map is in the US
  // ("Washington · 7, Oregon · 2"), the countries otherwise.
  const topCountries = [...perCountry].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const topStates = perCountry.size === 1 && perCountry.has("US") ? [...perState].sort((a, b) => b[1] - a[1]).slice(0, 8) : [];

  const legend = (
    <div className={s.legend} data-map-legend>
      <span className={s.legendCount} data-map-count>
        <b>{pins.length.toLocaleString("en-US")}</b> {prospects ? (pins.length === 1 ? "prospect" : "prospects") : pins.length === 1 ? "visitor" : "visitors"} on the map · <b>{onNow.toLocaleString("en-US")}</b> on the site now
        {perCountry.size > 0 ? ` · ${plural(perCountry.size, "country", "countries")}` : ""}
        {prospects && signedUp ? ` · ${plural(signedUp, "signed up", "signed up")}` : ""}
      </span>
      {kinds
        .filter(([, n]) => n > 0)
        .map(([stage, n]) => (
          <span key={stage} data-map-kind={stage}>
            <PinIcon colour={STAGE_COLOR[stage]} />
            {STAGE_LABEL[stage]} · <b>{n}</b>
          </span>
        ))}
      {fromAds > 0 && (
        <span>
          <i className={s.adRing} style={{ borderColor: AD_RING }} aria-hidden="true" />
          From an ad · <b>{fromAds}</b>
        </span>
      )}
      {party && lit.size > 0 && (
        <span className={s.legendParty} title="A US state lights up while a visitor on the map is in it; the colour is how it voted for president in 2024: blue Democratic, red Republican. The half-circle button on the map turns the lighting off." data-map-party-key>
          <i data-party="D" aria-hidden="true" />
          Dem <i data-party="R" aria-hidden="true" />
          Rep
        </span>
      )}
      {unplaced > 0 && <span className={s.legendNote}>{plural(unplaced, "visitor", "visitors")} without a known place: counted, not on the map</span>}
      {(topStates.length > 0 || topCountries.length > 0) && (
        <span className={s.chips} data-map-places>
          <em>Where</em>
          {topStates.length > 0
            ? topStates.map(([code, n]) => (
                <button key={code} type="button" onClick={() => flyToState(code)} title={`Show ${stateName(code)}`}>
                  {stateName(code)} · <b>{n}</b>
                </button>
              ))
            : topCountries.map(([cc, n]) => (
                <button key={cc} type="button" onClick={() => flyToCountry(cc)} title={`Show ${countryName(cc)}`}>
                  {flag(cc)} {countryName(cc)} · <b>{n}</b>
                </button>
              ))}
        </span>
      )}
      <button type="button" className={s.helpToggle} aria-expanded={help} aria-controls="traffic-map-guide" aria-label={help ? "Hide the guide" : "How the map works"} title={help ? "Hide the guide" : "How the map works"} onClick={() => setHelp((x) => !x)} data-map-help>
        ?
      </button>
    </div>
  );

  if (failed)
    return (
      <div className={s.map}>
        <div className={s.loading} data-traffic-map data-pins={pins.length} data-failed>
          The map could not be loaded. The list below still shows who is on the site.
        </div>
      </div>
    );
  if (!map || !full || !view || !us)
    return (
      <div className={s.map}>
        <div className={s.loading} data-traffic-map-loading>
          Loading the map…
        </div>
      </div>
    );

  const shapes = detailed && fine ? fine : map.countries;
  const showStates = Boolean(states) && (party || (detailed && overUS));
  const labelled = zoom >= 2.5;

  return (
    <div className={s.map}>
      <div
        ref={boxRef}
        className={s.box}
        data-wide={wide || undefined}
        onPointerLeave={() => setTip(null)}
        data-traffic-map
        data-pins={pins.length}
        data-shown={drawn.length}
        data-bubbles={clusters.length}
        data-zoom={zoom.toFixed(2)}
        data-moved={moved ? "true" : "false"}
        data-party={party ? "on" : "off"}
      >
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          className={s.svg}
          style={wide && fit ? { width: fit.w, height: fit.h } : { aspectRatio: `${full.w} / ${full.h}` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onBlur={() => setTip(null)}
          onDoubleClick={(e) => {
            const p = toMap(e.clientX, e.clientY);
            const v = viewRef.current!;
            // In by half about the point clicked (it stays under the pointer), held to the zoom's limit first.
            const w = Math.max(full.w / MOST_ZOOM, v.w / 2);
            byOwner();
            flyTo(zoomView(v, p.x, p.y, w / v.w));
          }}
          role="group"
          tabIndex={-1}
          aria-label={`World map: ${plural(pins.length, "visitor", "visitors")} in ${plural(places.length, "place", "places")}. Tab to the pins; the arrow keys go from one to the next, Enter opens one.`}
        >
          <MapBase map={map} shapes={shapes} states={showStates ? states : null} party={party} lit={lit} outlines={detailed && overUS} perCountry={perCountry} perState={perState} />
          {/* The pulses go under every bubble and pin, so a later one never veils an earlier pin; on the red-and-blue
              map they are ink rings, not a colour that melts into a red state. */}
          <g pointerEvents="none" data-pulses>
            {clusters.map((c) => c.now && <circle key={`ping-${c.key}`} cx={c.x} cy={c.y} r={13 * k} className={s.ping} {...(party ? RING : { fill: STAGE_COLOR.browsing })} />)}
            {drawn.map(({ v, x, y, d }) => v.now && <ellipse key={`ping-${v.visitor}`} cx={x + d[0] * k} cy={y + d[1] * k} rx={7 * k} ry={2.6 * k} className={s.ping} {...(party ? RING : { fill: STAGE_COLOR[v.stage] })} />)}
          </g>
          {drawn.map(({ v, x, y, d }) => {
            const on = v.visitor === selected;
            const size = (on ? 1.3 : 1) * k;
            const px = x + d[0] * k;
            const py = y + d[1] * k;
            const words = pinWords(v);
            return (
              <g
                key={v.visitor}
                data-visitor={v.visitor}
                data-stage={v.stage}
                data-now={v.now ? "true" : "false"}
                data-ad={v.ad ? "true" : undefined}
                data-key={`v:${v.visitor}`}
                data-tip={words}
                className={s.pin}
                opacity={v.now || on ? 1 : 0.86}
                role="button"
                tabIndex={stop === `v:${v.visitor}` ? 0 : -1}
                aria-pressed={on}
                aria-label={`${words}. Press Enter for more; the arrow keys go to the next visitor.`}
              >
                <ellipse cx={px} cy={py} rx={3.6 * k} ry={1.4 * k} fill="rgba(0,0,0,.35)" />
                <g transform={`translate(${px} ${py}) scale(${size})`}>
                  <path d={PIN} fill="none" stroke="var(--wm-ink)" strokeWidth={on ? 5.2 : 4.4} strokeLinejoin="round" opacity={0.9} />
                  <path d={PIN} fill={STAGE_COLOR[v.stage]} stroke={on ? "var(--wm-ink)" : "#fff"} strokeWidth={on ? 2.4 : 1.9} />
                  <circle cx={0} cy={-15} r={3} fill="#fff" />
                  {v.ad && <circle cx={0} cy={-15} r={5.6} fill="none" stroke={AD_RING} strokeWidth={1.6} />}
                </g>
              </g>
            );
          })}
          {/* The bubbles over the pins: a pin standing close to one never hides its number or takes its press. */}
          {clusters.map((c) => {
            const words = `${plural(c.count, "visitor", "visitors")} here${c.now ? ", someone on the site now" : ""} · press to zoom in`;
            return (
              <g key={`cluster-${c.key}`} data-cluster={c.key} data-count={c.count} data-key={`c:${c.key}`} data-tip={words} className={s.pin} role="button" tabIndex={stop === `c:${c.key}` ? 0 : -1} aria-label={words}>
                <circle cx={c.x} cy={c.y} r={(c.count > 99 ? 14 : 11) * k} fill="var(--wm-ink)" stroke="#fff" strokeWidth={2 * k} />
                <text x={c.x} y={c.y + 4 * k} textAnchor="middle" fontSize={11 * k} fontWeight={800} fill="#fff" pointerEvents="none">
                  {c.count}
                </text>
              </g>
            );
          })}
          {labelled &&
            loose.map((p) => (
              <text key={`label-${p.key}`} x={p.x + 12 * k} y={p.y - 10 * k} fontSize={11 * k} className={s.label} strokeWidth={3 * k} paintOrder="stroke" pointerEvents="none">
                {p.pins[0].city || countryName(p.pins[0].country)}
                {p.pins.length > 1 ? ` · ${p.pins.length}` : ""}
              </text>
            ))}
        </svg>

        <div className={s.controls}>
          <button type="button" title="Zoom in" aria-label="Zoom in" data-map-zoom="in" onClick={() => {
              byOwner();
              zoomAround(view.x + view.w / 2, view.y + view.h / 2, 0.6);
            }}>
            +
          </button>
          <button type="button" title="Zoom out" aria-label="Zoom out" data-map-zoom="out" onClick={() => {
              byOwner();
              zoomAround(view.x + view.w / 2, view.y + view.h / 2, 1 / 0.6);
            }}>
            −
          </button>
          <button type="button" title="Show everyone (the map follows the visitors again)" aria-label="Show everyone" data-map-fit onClick={showEveryone}>
            ◎
          </button>
          <button type="button" title="Whole world" aria-label="Whole world" data-map-world onClick={() => {
              byOwner();
              flyTo(full);
            }}>
            ⟲
          </button>
          <button type="button" title={party ? "States with visitors are lit red or blue: how they voted for president in 2024. Press to stop lighting them up" : "Light up states with visitors in red and blue (2024 vote)"} aria-label="US states in red and blue" aria-pressed={party} data-party-toggle onClick={() => setParty((x) => !x)}>
            ◐
          </button>
          <button type="button" title={wide ? "Back to the page · Esc" : "Full screen"} aria-label={wide ? "Exit full screen" : "Full screen"} aria-pressed={wide} data-map-full onClick={() => (wide ? closeWide() : openWide())}>
            <FullIcon out={wide} />
          </button>
        </div>
        {zoom > 1.05 && (
          <span className={s.zoomLevel} data-card={open ? "true" : "false"} data-map-zoom-level>
            {Math.round(zoom * 10) / 10}×{showStates ? " · US states" : detailed ? " · detailed" : ""}
          </span>
        )}

        {/* The name of what is under the pointer, or of the pin the keyboard is on */}
        {tip && !open && (
          <span className={s.tip} style={{ left: tip.x + 14, top: tip.y + 12 }} data-map-tip>
            {tip.text}
          </span>
        )}

        {/* Who is at the chosen place */}
        {open &&
          (() => {
            const list = [...open.pins].sort((a, b) => (a.visitor === selected ? -1 : b.visitor === selected ? 1 : b.lastAt.localeCompare(a.lastAt)));
            const v = list[0];
            const rest = list.slice(1, 60);
            const who = whoOf(v);
            return (
              <div className={s.card} data-traffic-card data-visitor-card={v.visitor}>
                <div className={s.cardHead}>
                  <div>
                    <b>
                      {flag(v.country)} {fullPlace(v)}
                    </b>
                    <span>{plural(open.pins.length, "visitor", "visitors")} here in this time</span>
                  </div>
                  <button type="button" aria-label="Close" onClick={() => onSelect(null)} data-traffic-card-close>
                    ×
                  </button>
                </div>
                <div className={s.cardBody}>
                  <div className={s.visitor} style={{ borderColor: STAGE_COLOR[v.stage] }}>
                    <p className={s.visitorTop}>
                      <em style={{ background: STAGE_COLOR[v.stage] }}>{STAGE_LABEL[v.stage]}</em>
                      {who && <b data-card-who>{who}</b>}
                      <span>
                        From {v.source}
                        {v.ad ? " · ad" : ""}
                      </span>
                      {v.campaign && <span>“{v.campaign}”</span>}
                      <span className={s.when} data-now={v.now ? "true" : "false"}>
                        {v.now ? "On the site now" : `Left ${ago(v.lastAt, at)}`}
                      </span>
                    </p>
                    <div className={s.nowOn}>
                      <span>{v.now ? "Now on" : "Last seen on"}</span>
                      <b>{v.lastPage}</b>
                      <small>
                        {plural(v.pageCount, "page", "pages")} since {since(v.firstAt, at)} · last move {ago(v.lastAt, at)}
                      </small>
                    </div>
                    <p className={s.meta}>{deviceLine(v)}</p>
                  </div>
                  {rest.length > 0 && (
                    <ul className={s.others}>
                      {rest.map((o) => (
                        <li key={o.visitor}>
                          <button type="button" onClick={() => onSelect(o.visitor)} data-card-other={o.visitor}>
                            <i style={{ background: STAGE_COLOR[o.stage] }} aria-hidden="true" />
                            <b>{whoOf(o) ?? STAGE_LABEL[o.stage]}</b>
                            <span>· {o.now ? "now on" : "last on"} {o.lastPage}</span>
                            <small>{o.now ? "on the site now" : ago(o.lastAt, at)}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {open.pins.length > 60 && <p className={s.meta}>and {plural(open.pins.length - 60, "more visitor", "more visitors")} here.</p>}
                </div>
              </div>
            );
          })()}
      </div>

      {legend}
      {help && (
        <div className={s.help} id="traffic-map-guide" data-map-guide>
          <ul>
            <li>Scroll or pinch to zoom, drag to move, double-click to zoom in. Zoomed in, the map turns detailed and shows the US states.</li>
            <li>Point at a pin for who it is; press it (or a row of the list below) for where they came from and what they did. The keyboard reaches the pins too: Tab, then the arrow keys, then Enter.</li>
            <li>A number is that many visitors too close together to show apart at this zoom: press it to zoom in to them.</li>
            <li>A pin pulses while its visitor is on the site (a page in the last 5 minutes). A violet ring: they came from an ad.</li>
            <li>A US state lights up red or blue, how it voted for president in 2024, while a visitor on the map is in it; the rest of the map keeps its colour. The half-circle button turns the lighting off.</li>
            <li>The map shows everyone by itself and follows new visitors until you move it; then it stays where you put it, and ◎ shows everyone again. The last button fills the screen with the map; Esc brings the page back.</li>
          </ul>
          <p className={s.helpKey}>
            {STAGES.filter((st) => !prospects || st !== "member").map((st) => (
              <span key={st}>
                <PinIcon colour={STAGE_COLOR[st]} />
                {STAGE_LABEL[st]}
              </span>
            ))}
            <span>
              <i className={s.adRing} style={{ borderColor: AD_RING }} aria-hidden="true" />
              From an ad
            </span>
          </p>
        </div>
      )}
    </div>
  );
});
