/**
 * A made-up Estately listing page for the tests (2026-12-08), in the shape its real pages had on that day: the page's
 * own data in one JSON script (`pageData.property`, `pageData.allImages`, each photo in four widths), and a few of the
 * photos shown as tags. The house is the tests' own (lib/data fixtures): nobody's.
 */
export interface EstatelyFixture {
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  status?: string;
  soldDate?: string | null;
  price?: number;
  /** A rental of the home, not its sale. */
  rental?: boolean;
  /** Photos in the data. */
  photos?: number;
  /** Photos the page shows as tags (the first of them). */
  shown?: number;
  /** Paths of the other listings of the address. */
  others?: string[];
  /** Entries put after the photos, as they are (to try what is not a photo). */
  extraImages?: unknown[];
}

const sizes = (i: number) => [
  { width: 900, url: `https://images.estately.net/139_NWM1_${i}_1700000000.jpg` },
  { width: 636, url: `https://images.estately.net/139_NWM1_${i}_1700000000_636x435.jpg` },
  { width: 320, url: `https://images.estately.net/139_NWM1_${i}_1700000000_320x212a.jpg` },
  { width: 100, url: `https://images.estately.net/139_NWM1_${i}_1700000000_100x74.jpg` },
];

export function estatelyHtml(o: EstatelyFixture = {}): string {
  const street = o.street ?? "4821 Orchard Loop Road";
  const city = o.city ?? "Fixture Falls";
  const state = o.state ?? "WA";
  const zip = o.zip ?? "98000";
  const price = o.price ?? 250_000;
  const photos = o.photos ?? 12;
  const usd = `$${price.toLocaleString("en-US")}`;
  const property = {
    address: street,
    bathrooms: 2.0,
    bedrooms: 3,
    city,
    imageCount: photos,
    lnForDisplay: "2400001",
    listPrice: price,
    price: usd,
    propertyType: "house",
    rental: o.rental ?? false,
    soldDate: o.soldDate ?? null,
    sqft: 1_800,
    state,
    status: o.status ?? "Active",
    zip,
    yearBuilt: 1978,
    duplicateMlses: (o.others ?? []).map((path) => ({ slug: path.split("/").pop(), path })),
  };
  const pageData = { id: "fixture", property, allImages: [...Array.from({ length: photos }, (_, i) => sizes(i)), ...(o.extraImages ?? [])] };
  const shown = Array.from({ length: Math.min(o.shown ?? Math.min(photos, 7), photos) }, (_, i) => `<img sizes="636px" srcSet="${sizes(i)[1].url} 636w, ${sizes(i)[0].url} 900w" src="${sizes(i)[1].url}" alt="">`).join("");
  return `<!doctype html><html><head><title>${street}, ${city}, ${state} ${zip} | MLS #2400001 | Estately</title>
<meta property="og:title" content="${street}, ${city}, ${state} ${zip}">
${photos ? `<meta property="og:image" content="${sizes(0)[0].url}">` : ""}</head>
<body><h1>${street}, ${city}, ${state} ${zip}</h1><p>${usd}</p><p>3 beds</p><p>2 baths</p><p>1,800 sqft</p><p>Built in 1978</p>
${shown}
<script type="application/json" class="js-react-on-rails-component" data-component-name="ListingsInfoPage" data-dom-id="ListingsInfoPage-react-component">${JSON.stringify({ pageData }).replace(/</g, "\\u003c")}</script>
</body></html>`;
}
