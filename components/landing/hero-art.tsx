import Image from "next/image";
import house from "@/public/brand/hero-contemporary.webp";

/*
 * The first screen's picture (2026-12-01, the owner: "lets put nice house pic instead for site appearance and lets not
 * box it perimeter ... like part of the screen"). A house at dusk, with no card, border or rounded edge: it is part of
 * the page. It bleeds to the right edge of the window and up under the bar, and fades into the page's green-black on
 * the left and at the bottom (the masks are in app/globals.css, ".hero-art"). The words stand on the page's own dark
 * ground, never on the bright part of the picture.
 *
 *   From 1280 px: beside the words, from a little before the words' right edge to the window's right edge.
 *   Under 1280 px: a band across the top of the first screen, full width, fading down into the words under it.
 *
 * The picture is an AI-generated illustration (public/brand/CREDITS.md): not a real house and not a finished project.
 * It says so on its face, quietly ("AI illustration"), and in its alt text. No figure stands on it or under it: the
 * before-and-after house and the sample's three figures are in "See the work" (before-after.tsx).
 *
 * It is the page's largest paint: loaded with the page (priority), as webp, at the width it is shown. On load it
 * settles in from a little larger (".hero-art-img"); under prefers-reduced-motion it simply stands there. Its box has
 * a fixed place and size, so nothing shifts as it loads.
 */
export function HeroArt() {
  return (
    <>
      <div className="hero-art" data-hero-art>
        <Image
          src={house}
          alt="An AI-generated illustration of a renovated contemporary house at dusk, its windows lit: not a real house."
          fill
          priority
          placeholder="blur"
          sizes="(min-width: 1280px) 75vw, 100vw"
          className="hero-art-img object-cover"
          draggable={false}
        />
        {/* Under the bar the sky is darkened a little, so the bar's links keep their contrast. */}
        <span className="hero-art-top" aria-hidden />
      </div>
      <span className="pointer-events-none absolute right-3 top-3 z-10 rounded-[4px] bg-[#111611]/60 px-2 py-1 text-[10px] font-medium tracking-[0.08em] text-[#d5dad2] sm:right-6 xl:right-8" data-hero-art-label>
        AI illustration
      </span>
    </>
  );
}
