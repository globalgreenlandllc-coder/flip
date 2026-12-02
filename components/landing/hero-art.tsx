import Image from "next/image";
import house from "@/public/brand/hero-contemporary.webp";

/*
 * The first screen's picture (2026-12-01, the owner: "lets put nice house pic instead for site appearance and lets not
 * box it perimeter ... like part of the screen"). A house at dusk, with no card, border or rounded edge: it is part of
 * the page. Its place, its fades and how much room it takes are in app/globals.css (".hero-art"):
 *
 *   From 1,024 px wide, and on a phone held sideways: beside the words, from a little before the words' right edge to
 *     the window's right edge and up under the bar, faded into the page on the left and at the bottom.
 *   Narrower: a band across the top of the first screen, edge to edge, faded at its top and down into the words. The
 *     band is never taller than three tenths of the screen, so the orange button stays on the first screen.
 *
 * The words stand on the page's own dark ground, never on a bright part of the picture.
 *
 * The picture is an AI-generated illustration (public/brand/CREDITS.md): not a real house and not a finished project.
 * It says so on its face, quietly ("AI illustration"), and in its alt text. No figure stands on it or under it: the
 * before-and-after house and the sample's three figures are in "See the work" (before-after.tsx).
 *
 * It is the page's largest paint: preloaded with the page, at high priority, as webp. Beside the words its box is about
 * 778 px high whatever the window's width, so the picture is drawn about 1,168 px wide there (`sizes`); the file is
 * 1,536 px wide, so on a screen with two pixels to the point it is a little soft. Where the picture stands in its box
 * is one value (--hero-art-pos, set with the layouts in globals.css) given inline, so the blurred placeholder Next
 * paints first stands exactly where the picture will. On load the picture settles in from a little larger and a thin
 * veil lifts off it (".hero-art-img", ".hero-art::after"): the picture itself is painted whole from its first frame,
 * and under prefers-reduced-motion nothing moves. Its box has a fixed place and size, so nothing shifts as it loads.
 */
export function HeroArt() {
  return (
    <>
      <div className="hero-art" data-hero-art>
        <Image
          src={house}
          alt="An AI-generated illustration of a modern house at dusk: not a real house."
          fill
          preload
          fetchPriority="high"
          placeholder="blur"
          sizes="(min-width: 1024px) 1168px, 100vw"
          className="hero-art-img object-cover"
          style={{ objectPosition: "var(--hero-art-pos)" }}
          draggable={false}
        />
        {/* Under the bar the sky is darkened a little, so the bar's links keep their contrast. */}
        <span className="hero-art-top" aria-hidden />
      </div>
      <span className="hero-art-label pointer-events-none absolute right-3 top-3 z-10 rounded-[4px] bg-[#111611]/60 px-2 py-1 text-[10px] font-medium tracking-[0.08em] text-[#d5dad2] sm:right-6 lg:right-8" data-hero-art-label>
        AI illustration
      </span>
    </>
  );
}
