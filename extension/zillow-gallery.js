// The home's whole photo gallery from a Zillow page's own data (2026-11-29), for the button on a listing page.
//
// Zillow shows the first few photos and keeps every photo of the home in the page's data (<script id="__NEXT_DATA__">,
// or on older pages <script id="hdpApolloPreloadedData">), in a cache of answers about homes. Only the home the page's
// link names (".../12345678_zpid/") is taken, or, where the link names none, the home the page says it is about; a link
// and a page that name two homes give nothing, and so do the cache's other homes. For each photo, the largest JPEG no
// wider than 1536 from the uncropped list, else its narrowest, else its plain JPEG link. The same rules as the app's
// reader (lib/listing/page-gallery.ts); both are tested against the same kind of page.
//
// Loaded before content-listing.js; it defines renoflipZillowGallery(dataText, pageUrl) -> [links] and
// renoflipWithGallery(gallery, shown, cap): the gallery alone when it has 5 photos or more, or at least as many as the
// page shows; only a thin gallery shorter than the page is followed by the shown photos it lacks.
// Written from lib/listing/zillow-gallery-script.ts (the source of truth, with THIN_GALLERY from page-gallery.ts).
(() => {
  const MAX_WIDTH = 1536;
  const MAX_GALLERY = 60;
  const MAX_DATA_CHARS = 2500000;
  const LISTS = ["originalPhotos", "responsivePhotosOriginalRatio", "responsivePhotos", "hugePhotos", "photos"];
  const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const zpidOf = (v) => {
    if (typeof v === "number" && Number.isSafeInteger(v) && v > 0) return String(v);
    if (typeof v === "string" && /^\d{1,15}$/.test(v) && Number(v) > 0) return String(Number(v));
    return null;
  };
  const fromLink = (url) => {
    try {
      const m = new URL(url).pathname.match(/\/(\d{1,15})_zpid(?:\/|$)/);
      return m ? zpidOf(m[1]) : null;
    } catch (e) {
      return null;
    }
  };
  const pageZpid = (data) => {
    if (!isObject(data)) return null;
    const component = data.props && data.props.pageProps && data.props.pageProps.componentProps;
    return zpidOf(isObject(component) ? component.zpid : undefined) || zpidOf(isObject(data.query) ? data.query.zpid : undefined) || zpidOf(data.zpid);
  };
  const caches = (data) => {
    const out = [];
    let nodes = 0;
    const walk = (node, depth) => {
      if (depth > 8 || nodes > 5000 || out.length >= 4) return;
      nodes++;
      if (Array.isArray(node)) return node.slice(0, 50).forEach((v) => walk(v, depth + 1));
      if (!isObject(node)) return;
      for (const key of Object.keys(node)) {
        const value = node[key];
        if (key === "gdpClientCache" || key === "apiCache") {
          let cache = value;
          if (typeof value === "string") {
            if (value.length > MAX_DATA_CHARS) continue;
            try {
              cache = JSON.parse(value);
            } catch (e) {
              continue;
            }
          }
          if (isObject(cache)) out.push(cache);
        } else if (value && typeof value === "object") walk(value, depth + 1);
      }
    };
    walk(data, 0);
    return out;
  };
  const link = (entry) => {
    if (typeof entry === "string") return entry;
    if (!isObject(entry)) return null;
    const jpegs = (isObject(entry.mixedSources) && Array.isArray(entry.mixedSources.jpeg) ? entry.mixedSources.jpeg : [])
      .slice(0, 40)
      .filter((s) => isObject(s) && typeof s.url === "string" && typeof s.width === "number" && isFinite(s.width) && s.width > 0);
    const fits = jpegs.filter((s) => s.width <= MAX_WIDTH).sort((a, b) => b.width - a.width);
    if (fits.length) return fits[0].url;
    const wider = jpegs.sort((a, b) => a.width - b.width);
    if (wider.length) return wider[0].url;
    return typeof entry.url === "string" && /\.jpe?g(?:$|[?#])/i.test(entry.url) ? entry.url : null;
  };

  // A gallery with fewer photos than this is thin (THIN_GALLERY in the app's page-gallery.ts, written in here).
  const THIN_GALLERY = 5;
  // A photo's identity across its sizes: the hash on zillowstatic-style links, otherwise the link without its query.
  // The app's photoKey (fetch-listing.ts) also strips size words from other sites' links; the two differ only for
  // non-Zillow links, which never meet a gallery here (the gallery is Zillow's, and a thin one merges with Zillow's own
  // photo links), so the difference has no effect.
  const photoKey = (u) => {
    const m = /\/fp\/([0-9a-f]{32})/i.exec(String(u));
    return m ? m[1] : String(u).split(/[?#]/)[0];
  };
  globalThis.renoflipPhotoKey = photoKey;

  // The gallery with the photos the page shows, the same rule as the app's reader (fetch-listing.ts withGallery): the
  // gallery alone when it has THIN_GALLERY photos or more, or at least as many as the page shows; only a thin gallery
  // shorter than the page is followed by the shown photos it does not have (a Zillow page also shows the nearby homes'
  // cards, which must never follow the home's own photos). At most cap of them.
  globalThis.renoflipWithGallery = function renoflipWithGallery(gallery, shown, cap) {
    const own = [];
    const have = new Set();
    for (const u of gallery) {
      const k = photoKey(u);
      if (!have.has(k)) {
        have.add(k);
        own.push(u);
      }
    }
    let out;
    if (!own.length) out = shown.slice();
    else if (own.length >= THIN_GALLERY || own.length >= shown.length) out = own;
    else {
      out = own.slice();
      for (const u of shown) {
        const k = photoKey(u);
        if (!have.has(k)) {
          have.add(k);
          out.push(u);
        }
      }
    }
    return out.slice(0, cap);
  };

  globalThis.renoflipZillowGallery = function renoflipZillowGallery(dataText, pageUrl) {
    if (typeof dataText !== "string" || !dataText || dataText.length > MAX_DATA_CHARS) return [];
    let data;
    try {
      data = JSON.parse(dataText);
    } catch (e) {
      return [];
    }
    const named = fromLink(pageUrl);
    const own = pageZpid(data);
    if (named && own && named !== own) return [];
    const subject = named || own;
    if (!subject) return [];
    const out = [];
    for (const cache of caches(data)) {
      for (const answer of Object.values(cache).slice(0, 100)) {
        const property = isObject(answer) && isObject(answer.property) ? answer.property : null;
        if (!property || zpidOf(property.zpid) !== subject) continue;
        for (const list of LISTS) {
          const entries = property[list];
          if (!Array.isArray(entries) || entries.length === 0) continue;
          const links = entries.slice(0, MAX_GALLERY).map(link).filter((u) => typeof u === "string" && /^https?:\/\//.test(u));
          if (!links.length) continue;
          for (const u of links) if (out.indexOf(u) < 0 && out.length < MAX_GALLERY) out.push(u);
          break;
        }
      }
    }
    return out;
  };
})();
