import Image from "next/image";
import exterior from "@/public/brand/concept-exterior.jpg";

/*
 * Where the screen is too narrow for the picture to stand beside the words (under 1024 pixels), the first screen
 * still gets the house: a band of the picture between the paragraph and the form, the form's card overlapping its
 * foot. It is the "after" half of the first screen's own picture (components/landing/hero-house.tsx, which follows the
 * form with its spots and its before-and-after), so nothing more is downloaded for it; it carries the same labels
 * (an AI-generated illustration, SAMPLE DATA), and leads down to the picture you can open. Short on a phone (the form covers its foot), so the
 * form's button stays in the first screen. From 1024 pixels up the picture stands beside the words and this is gone.
 */
/** The picture file is twice as wide as the box that shows a half of it: sized for that at each width. */
export const HERO_PICTURE_SIZES = "(min-width: 1280px) 1200px, (min-width: 1024px) 100vw, (min-width: 800px) 1520px, 200vw";

export function HeroBand() {
  return (
    <a
      href="#see-house"
      aria-label="A sample of what RenoFlip points out on a house: further down"
      className="relative mx-auto -mb-[76px] mt-5 block h-[96px] max-w-[720px] overflow-hidden rounded-[16px] bg-[#e9ecf0] text-left sm:-mb-[84px] sm:mt-7 sm:h-[212px] lg:hidden"
      data-hero-band
    >
      {/* The file is before | after: the band shows its right half. */}
      <span className="absolute inset-y-0 right-0 block w-[200%]">
        <Image src={exterior} alt="" fill loading="eager" fetchPriority="high" sizes={HERO_PICTURE_SIZES} className="object-cover object-[100%_44%]" />
      </span>
      <span className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1 sm:left-3 sm:top-3 sm:flex-row sm:items-center sm:gap-2">
        <span className="rounded-[4px] bg-black/70 px-2 py-0.5 text-[11px] font-semibold leading-tight text-white" data-hero-band-label>
          AI-generated illustration: not a real house
        </span>
        <span className="rounded-[4px] bg-white/95 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.05em] text-[#5f5871]" data-hero-band-tag>
          SAMPLE DATA
        </span>
      </span>
      <span className="absolute right-3 top-3 hidden items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold leading-tight text-[#141820] shadow-[0_4px_12px_rgb(0_0_0_/_0.25)] sm:inline-flex" aria-hidden>
        A sample of what RenoFlip points out
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5v14M6 13l6 6 6-6" />
        </svg>
      </span>
    </a>
  );
}
