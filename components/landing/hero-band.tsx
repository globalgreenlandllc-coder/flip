import Image from "next/image";
import exterior from "@/public/brand/concept-exterior.jpg";
import { Icon } from "@/components/ui/icon";

/*
 * Where the screen is too narrow for the picture to stand beside the words (under 1024 pixels), the first screen
 * still gets the house: a band of the picture between the paragraph and the form, the form's card overlapping its
 * foot. It is the "after" half of the first screen's own picture (components/landing/hero-house.tsx, which follows the
 * form with its spots and its before-and-after), so nothing more is downloaded for it; it carries the same label, and
 * a link down to the picture you can open. From 1024 pixels up the picture stands beside the words and this is gone.
 */
/** The picture file is twice as wide as the box that shows a half of it: sized for that at each width. */
export const HERO_PICTURE_SIZES = "(min-width: 1280px) 1200px, (min-width: 1024px) 100vw, (min-width: 800px) 1520px, 200vw";

export function HeroBand() {
  return (
    <div className="relative mx-auto -mb-[84px] mt-7 h-[168px] max-w-[720px] overflow-hidden rounded-[16px] bg-[#e9ecf0] text-left sm:h-[212px] lg:hidden" data-hero-band>
      {/* The file is before | after: the band shows its right half. */}
      <div className="absolute inset-y-0 right-0 w-[200%]">
        <Image src={exterior} alt="Illustration of a one-storey house after renovation: fresh paint, a new front door and a tidy yard" fill loading="eager" fetchPriority="high" sizes={HERO_PICTURE_SIZES} className="object-cover object-[100%_46%]" />
      </div>
      <span className="absolute left-3 top-3 rounded-[4px] bg-black/70 px-2 py-1 text-[11px] font-semibold leading-tight text-white" data-hero-band-label>
        AI-generated illustration: not a real house
      </span>
      <a href="#see-house" className="absolute right-3 top-3 hidden items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold leading-tight text-[#141820] shadow-[0_4px_12px_rgb(0_0_0_/_0.25)] min-[430px]:inline-flex">
        See what RenoFlip reads in it
        <Icon name="arrow" className="h-3 w-3 rotate-90" strokeWidth={2.4} />
      </a>
    </div>
  );
}
