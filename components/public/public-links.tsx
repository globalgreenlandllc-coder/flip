import Link from "next/link";
import { footerPages } from "@/lib/seo/site";

/**
 * The links to the pages written for search (/pricing, /sample-property-analysis), for the foot of every public page:
 * the home page, the pages themselves and the three policies. They are the published pages of the same list the sitemap
 * is made from (lib/seo/site.ts footerPages), so a page that is published is linked from every public page.
 */
export function PublicLinks({ current, className = "" }: { current?: string; className?: string }) {
  return (
    <nav aria-label="RenoFlip" className={className} data-public-links>
      {footerPages().map((p, i) => (
        <span key={p.path}>
          {i > 0 && <span aria-hidden> · </span>}
          {current === p.path ? (
            <span aria-current="page" className="font-semibold">
              {p.label}
            </span>
          ) : (
            <Link href={p.path} className="underline-offset-2 hover:underline" data-public-link={p.path}>
              {p.label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}
