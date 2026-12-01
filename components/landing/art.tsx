/*
 * The landing page's own drawings (2026-11-30): line illustrations in the page's colours, drawn here as SVG. They are
 * pictures of the idea of a step, not screenshots and not data: no number, address or result is drawn in them, and
 * each is hidden from a screen reader (the words beside it say what it shows). Since the owner's design concept
 * (2026-12-01) the steps have no drawings; the map on the deal finder's way in stays.
 */

const INK = "#141820";
const LINE = "#a9b0bb";
const GROUND = "#f1f3f6";
const ORANGE = "#ff6a3d";

/** A map pin: `hot` in orange with a ring, else a grey dot. */
function Pin({ x, y, hot = false }: { x: number; y: number; hot?: boolean }) {
  if (!hot) return <circle cx={x} cy={y} r="4" fill="#fff" stroke={LINE} strokeWidth="2" />;
  return (
    <g>
      <circle cx={x} cy={y} r="11" fill={ORANGE} fillOpacity="0.18" />
      <path d={`M${x} ${y + 9}c-5-6.2-8-9.6-8-13.4a8 8 0 0 1 16 0c0 3.8-3 7.2-8 13.4Z`} fill={ORANGE} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx={x} cy={y - 4.6} r="2.6" fill="#fff" />
    </g>
  );
}

/** "Find deals by ZIP code": a made-up piece of a map, streets and all, with homes for sale as dots and the promising ones as pins. */
export function ZipMapArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 520 180" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden data-art="map">
      <rect width="520" height="180" fill={GROUND} />
      {/* Water, a park. */}
      <path d="M-10 128c40-16 70 6 112-6s58-30 96-22 38 30 82 26 60-34 104-30 70 22 146 6v90H-10Z" fill="#dfe8f1" />
      <path d="M356 22h74a8 8 0 0 1 8 8v34a8 8 0 0 1-8 8h-74a8 8 0 0 1-8-8V30a8 8 0 0 1 8-8Z" fill="#dcebdf" />
      {/* Streets. */}
      <g stroke="#fff" strokeWidth="7" strokeLinecap="round" fill="none">
        <path d="M-10 46h540M-10 92h330M118-10v112M214-10v124M300-10v118M470-10v150M36-10v130" />
        <path d="M320 92c40 0 60 18 100 18h110" />
      </g>
      <g stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.9">
        <path d="M-10 20h540M-10 70h300M78-10v104M166-10v112M258-10v110M392 72v60M520 86H420" />
      </g>
      {/* A ZIP code's edge. */}
      <path d="M22 10h258a10 10 0 0 1 10 10v84a10 10 0 0 1-10 10H22" fill="none" stroke={INK} strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="5 6" />
      <path d="M306 14h196a8 8 0 0 1 8 8v112" fill="none" stroke={INK} strokeOpacity="0.25" strokeWidth="1.6" strokeDasharray="5 6" />
      {/* Homes for sale, and the ones worth a look. */}
      <Pin x={58} y={33} />
      <Pin x={96} y={82} />
      <Pin x={142} y={58} />
      <Pin x={236} y={34} />
      <Pin x={278} y={82} />
      <Pin x={338} y={104} />
      <Pin x={436} y={98} />
      <Pin x={492} y={34} />
      <Pin x={190} y={84} hot />
      <Pin x={66} y={62} hot />
      <Pin x={452} y={62} hot />
    </svg>
  );
}
