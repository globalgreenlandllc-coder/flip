import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ContactLine, LegalLinks } from "@/components/legal/legal-page";
import { PublicLinks } from "@/components/public/public-links";
import { isPublished } from "@/lib/seo/site";

/*
 * The frame of a public page written for search (/pricing, /sample-property-analysis; lib/seo/site.ts PUBLIC_PAGES): the
 * landing page's night ground, its bar and its one-row footer, so a visitor who arrives from a search is on the same
 * site as one who arrives at the home page. The bar's links are real addresses (a page, not a place on a page); the
 * line under it says where the page sits ("RenoFlip / Pricing"), and the page's structured data says the same
 * (lib/seo/json-ld.ts breadcrumbNode).
 *
 * The footer's links (components/public/public-links.tsx) are the published public pages, from the same list as the
 * sitemap; the bar shows a page's link only while that page is published.
 */

/** The landing's container (app/page.tsx WRAP): 1360 wide with 52 of air at each side on a laptop. */
export const WRAP = "mx-auto w-full max-w-[1360px] px-4 sm:px-8 lg:px-[52px]";

const BAR_LINKS = [
  ["/#nx-how", "How it works"],
  ["/sample-property-analysis", "Sample"],
  ["/pricing", "Pricing"],
] as const;

export function PublicFrame({ path, crumb, signedIn, children }: { path: string; crumb: string; signedIn: boolean; children: React.ReactNode }) {
  return (
    <div className="on-night flex-1 bg-[#111611] text-[#f3f3ed]" data-public-page={path}>
      <header className={WRAP}>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-[#2c342d] py-4 sm:h-[91px] sm:py-0">
          <span className="sm:hidden">
            <Logo size="sm" tone="light" />
          </span>
          <span className="hidden sm:inline-flex">
            <Logo tone="light" />
          </span>
          <div className="flex w-full items-center justify-between gap-4 sm:w-auto sm:gap-7">
            <nav aria-label="Main" className="flex items-center gap-4 whitespace-nowrap text-[12px] text-[#c9cec6] sm:gap-7 sm:text-[13px]">
              {BAR_LINKS.filter(([href]) => href.startsWith("/#") || isPublished(href)).map(([href, label]) =>
                href === path ? (
                  <span key={href} aria-current="page" className="py-2 font-semibold text-white">
                    {label}
                  </span>
                ) : (
                  <Link key={href} href={href} className="py-2 transition-colors hover:text-white">
                    {label}
                  </Link>
                ),
              )}
            </nav>
            <Link href={signedIn ? "/app" : "/sign-in"} className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-[7px] border border-[#59625a] bg-white/[0.02] px-3.5 text-[12px] font-medium text-[#f3f3ed] transition-colors hover:border-white sm:px-6 sm:text-[13px]" data-nav-workspace>
              Open workspace <span aria-hidden>↗</span>
            </Link>
          </div>
        </div>
        <nav aria-label="Breadcrumb" className="pt-5 text-[12px] text-[#aeb7aa]" data-crumbs>
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="underline-offset-2 hover:text-white hover:underline">
                RenoFlip
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="text-[#e5e7e0]">
              {crumb}
            </li>
          </ol>
        </nav>
      </header>

      <main>{children}</main>

      <footer className={WRAP}>
        <div className="flex flex-col gap-4 border-t border-[#2c342d] py-6 text-[11px] text-[#aeb7aa] md:flex-row md:items-center md:justify-between md:gap-8">
          <Logo size="sm" tone="light" />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <PublicLinks current={path} className="[&_a:hover]:text-white" />
            <LegalLinks className="[&_a:hover]:text-white" />
            <ContactLine className="[&_a:hover]:text-white" />
          </div>
        </div>
        <p className="pb-8 text-[11px] text-[#8f988f]">Estimates, not appraisals. © {new Date().getUTCFullYear()} RenoFlip.</p>
      </footer>
    </div>
  );
}
