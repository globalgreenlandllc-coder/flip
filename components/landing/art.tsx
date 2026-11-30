/*
 * The landing page's own drawings (2026-11-30): line illustrations in the page's colours, drawn here as SVG. They are
 * pictures of the idea of a step, not screenshots and not data: no number, address or result is drawn in them, and
 * each is hidden from a screen reader (the words beside it say what it shows).
 */

const INK = "#141820";
const LINE = "#a9b0bb";
const SOFT = "#e3e6eb";
const GROUND = "#f1f3f6";
const ORANGE = "#ff6a3d";
const GOOD = "#1b6b3e";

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

const frame = { fill: "#fff", stroke: INK, strokeWidth: 1.6, strokeLinejoin: "round" as const };
const thin = { fill: "none", stroke: INK, strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

/** The four steps of "How it works", one drawing each. */
export function StepArt({ step, room = true, className = "" }: { step: 0 | 1 | 2 | 3; /** The last step: draw a room before and after (only where the page offers AI pictures). */ room?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 240 84" className={className} aria-hidden data-art={`step-${step + 1}`} data-room={step === 3 ? room : undefined}>
      <rect width="240" height="84" rx="10" fill={GROUND} />
      {step === 0 && (
        <g>
          {/* A piece of a map with its pins… */}
          <rect x="16" y="14" width="96" height="56" rx="7" fill="#fff" stroke={SOFT} strokeWidth="1.6" />
          <path d="M16 38h96M16 54h60M48 14v56M84 14v42" stroke={SOFT} strokeWidth="3" />
          <Pin x={36} y={30} />
          <Pin x={98} y={62} />
          <Pin x={68} y={44} hot />
          {/* …or a listing's link. */}
          <text x="124" y="46" fontSize="10" fontWeight="700" fill={LINE}>
            or
          </text>
          <rect x="142" y="30" width="84" height="24" rx="12" {...frame} />
          <path d="M156 42a4 4 0 0 1 4-4h4M168 46h-4a4 4 0 0 1-4-4M162 42h6" {...thin} />
          <path d="M178 42h36" stroke={LINE} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      {step === 1 && (
        <g>
          {/* Three photos, each with what the reading leaves under it. */}
          {[18, 90, 162].map((x, i) => (
            <g key={x}>
              <rect x={x} y="12" width="60" height="42" rx="5" {...frame} />
              <path d={`M${x + 6} 46l13-15 10 10 7-7 18 12`} {...thin} stroke={LINE} />
              <circle cx={x + 46} cy="23" r="4" fill="none" stroke={LINE} strokeWidth="1.6" />
              {[0, 1, 2, 3, 4].map((n) => (
                <rect key={n} x={x + n * 12.4} y="62" width="10" height="5" rx="2.5" fill={n < [2, 4, 3][i] ? (i === 0 ? ORANGE : INK) : SOFT} />
              ))}
            </g>
          ))}
        </g>
      )}
      {step === 2 && (
        <g>
          {/* The deal in one line: five figures, the last one what is left. */}
          {[0, 1, 2, 3, 4].map((n) => (
            <g key={n}>
              <rect x={14 + n * 44} y="18" width="36" height="24" rx="6" fill={n === 4 ? "#e4f3e9" : "#fff"} stroke={n === 4 ? GOOD : INK} strokeWidth="1.6" />
              <path d={`M${21 + n * 44} 27h14M${21 + n * 44} 33h22`} stroke={n === 4 ? GOOD : LINE} strokeWidth="2.4" strokeLinecap="round" />
              {n < 4 && <path d={`M${51.5 + n * 44} 30h5m-2.5-2.5 2.5 2.5-2.5 2.5`} {...thin} strokeWidth="1.3" />}
            </g>
          ))}
          {/* Where the sale price goes. */}
          <rect x="14" y="56" width="212" height="9" rx="4.5" fill={SOFT} />
          <rect x="14" y="56" width="128" height="9" rx="4.5" fill="#2a3441" />
          <rect x="138" y="56" width="34" height="9" fill="#6b7686" />
          <rect x="172" y="56" width="26" height="9" fill="#b3bac5" />
          <path d="M198 56h23.5a4.5 4.5 0 0 1 0 9H198Z" fill={GOOD} />
        </g>
      )}
      {step === 3 && (
        <g>
          {/* The plan's controls… */}
          <path d="M18 26h78M18 44h78M18 62h78" stroke={SOFT} strokeWidth="5" strokeLinecap="round" />
          <path d="M18 26h44M18 44h20M18 62h60" stroke={INK} strokeWidth="5" strokeLinecap="round" />
          <circle cx="62" cy="26" r="6.5" fill="#fff" stroke={INK} strokeWidth="1.6" />
          <circle cx="38" cy="44" r="6.5" fill={ORANGE} stroke="#fff" strokeWidth="1.6" />
          <circle cx="78" cy="62" r="6.5" fill="#fff" stroke={INK} strokeWidth="1.6" />
          {room ? (
            <g>
              {/* …and a room before and after the work. */}
              <rect x="124" y="14" width="100" height="56" rx="7" {...frame} />
              <path d="M174 14v56" stroke={INK} strokeWidth="1.6" />
              <path d="M132 58l12-14 9 8 6-6 15 12" {...thin} stroke={LINE} />
              <path d="M174 58l10-12 8 7 7-9 17 14" {...thin} stroke={GOOD} />
              <circle cx="206" cy="27" r="4" fill="none" stroke={GOOD} strokeWidth="1.6" />
              <circle cx="174" cy="42" r="7" fill={INK} />
              <path d="M171.5 39.5 169 42l2.5 2.5M176.5 39.5 179 42l-2.5 2.5" fill="none" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ) : (
            <g>
              {/* …and the result, saved to keep. */}
              <path d="M142 12h46l18 18v42h-64Z" {...frame} />
              <path d="M188 12v18h18" {...thin} />
              <path d="M152 40h38M152 50h44M152 60h26" stroke={LINE} strokeWidth="2.4" strokeLinecap="round" />
            </g>
          )}
        </g>
      )}
    </svg>
  );
}
