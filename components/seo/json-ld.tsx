import { serializeJsonLd } from "@/lib/seo/json-ld";

/**
 * A page's structured data, in the page's own HTML (lib/seo/json-ld.ts builds it; the text is escaped there so that
 * nothing in it can end the script).
 */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" data-json-ld dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
