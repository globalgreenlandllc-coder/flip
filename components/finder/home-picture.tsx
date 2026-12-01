"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import type { HomePicture as Picture } from "@/lib/finder/home-picture";

/**
 * The top of a Find deals card (lib/finder/home-picture.ts says which): the listing photo of a home the person has saved,
 * else the satellite view of its spot with the home marked in the middle, else the quiet panel with a house. What it is
 * is said on it: a satellite view is never passed off as a photo of the house. `children`: what sits over it (the badge).
 */
export function HomePicture({ picture, children }: { picture: Picture; children?: React.ReactNode }) {
  // A saved photo that does not load (its link has run out, the site is down): what would stand without it, the
  // satellite view or the panel.
  const [coverFailed, setCoverFailed] = useState(false);
  const shown = picture.kind === "cover" && coverFailed ? picture.instead : picture;
  return (
    <div className="relative h-36 overflow-hidden rounded-t-[13px] bg-gradient-to-br from-[#eef0ea] via-[#e3e7df] to-[#d7dcd6]" data-finder-picture={shown.kind}>
      {shown.kind === "cover" ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- RenoFlip's own photo address, signed per person: not an optimisable static image. */}
          <img src={shown.url} alt="" loading="lazy" decoding="async" onError={() => setCoverFailed(true)} className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" data-finder-cover />
          <PictureTag>From your saved analysis</PictureTag>
        </>
      ) : shown.kind === "satellite" ? (
        <>
          {/* The tiles laid edge to edge, moved so that the home is in the middle of the card whatever its width. */}
          <div aria-hidden className="absolute left-1/2 top-1/2" style={{ width: shown.spot.width, height: shown.spot.height, transform: `translate(${-shown.spot.x}px, ${-shown.spot.y}px)` }} data-finder-satellite>
            {shown.spot.tiles.map((t) => (
              // eslint-disable-next-line @next/next/no-img-element -- map tiles, drawn as they come: nothing to optimise.
              <img key={t.url} src={t.url} alt="" width={256} height={256} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} className="absolute max-w-none select-none" style={{ left: t.left, top: t.top }} />
            ))}
          </div>
          {/* Which home: a pin in the middle. */}
          <span aria-hidden className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-orange shadow-[0_0_0_2px_rgb(16_24_32_/_0.45),0_2px_8px_rgb(16_24_32_/_0.4)]" data-finder-satellite-pin />
          <PictureTag>Satellite view · USGS</PictureTag>
        </>
      ) : (
        <Icon name="home" className="absolute -bottom-3 -right-2 h-28 w-28 text-white/70 transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none" strokeWidth={1.2} />
      )}
      <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function PictureTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="absolute bottom-2.5 left-3 rounded-md bg-ink-950/70 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm" data-finder-picture-tag>
      {children}
    </span>
  );
}
