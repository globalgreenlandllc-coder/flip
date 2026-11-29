// On a listing page: one button that opens RenoFlip with the photos and facts.
(() => {
  const APP = "https://www.renoflip.app";
  // A query string has room for this many photo links; the app reads fewer still.
  const MAX_PHOTOS = 30;
  if (document.getElementById("flip-analyze-btn")) return;

  // The home's whole gallery from the page's own data, where the page has it (Zillow; zillow-gallery.js). The page
  // itself shows only the first few photos, which is all document.images can see.
  function galleryFromPageData() {
    if (typeof globalThis.renoflipZillowGallery !== "function") return [];
    for (const id of ["__NEXT_DATA__", "hdpApolloPreloadedData"]) {
      const script = document.getElementById(id);
      const photos = script ? globalThis.renoflipZillowGallery(script.textContent || "", location.href) : [];
      if (photos.length) return photos;
    }
    return [];
  }

  function collect() {
    const text = (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 2000);
    const seen = new Set();
    const shown = [];
    for (const img of Array.from(document.images)) {
      const s = img.currentSrc || img.src;
      if (!/^https?:/.test(s)) continue;
      if (!/(zillowstatic|cdn-redfin|rdcpix|ssl\.cdn|photos|images|media)/i.test(s)) continue;
      if (/(logo|icon|avatar|sprite|map|pixel)/i.test(s)) continue;
      if (seen.has(s)) continue;
      seen.add(s);
      shown.push(s);
    }
    // The gallery alone when it has at least as many photos as the page shows; otherwise the gallery, then the shown
    // photos it lacks (zillow-gallery.js renoflipWithGallery, the app's own rule).
    const merge = globalThis.renoflipWithGallery;
    const photos = typeof merge === "function" ? merge(galleryFromPageData(), shown, MAX_PHOTOS) : shown.slice(0, MAX_PHOTOS);
    return { photos, text };
  }

  const btn = document.createElement("button");
  btn.id = "flip-analyze-btn";
  btn.textContent = "Analyze in RenoFlip";
  Object.assign(btn.style, {
    position: "fixed", right: "20px", bottom: "20px", zIndex: "2147483647",
    background: "#0b1220", color: "#fff", border: "0", borderRadius: "10px",
    padding: "12px 16px", font: "600 14px system-ui, -apple-system, sans-serif",
    boxShadow: "0 10px 30px rgba(11,18,32,.35)", cursor: "pointer",
  });
  btn.addEventListener("click", () => {
    const { photos, text } = collect();
    const q = new URLSearchParams({ listing: location.href, photos: photos.join(","), text });
    window.open(`${APP}/app?${q.toString()}`, "_blank");
  });
  document.body.appendChild(btn);
})();
