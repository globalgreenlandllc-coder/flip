import { safeFetch } from "@/lib/net/safe-fetch";
import { sniffImage, type ImageMediaType } from "./image-type";
import type { PhotoInput } from "./analyze-photos";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";
const MAX_BYTES = 4_500_000;

/**
 * Fetch a listing photo ourselves and hand Claude the bytes. Listing CDNs
 * sometimes refuse non-browser fetches, and one bad URL must not sink the
 * whole analysis; failures come back as null and are skipped.
 *
 * The link is whatever a person pasted, so it goes through safeFetch (public
 * internet only, size cap, deadline), and the file must really be an image:
 * its first bytes decide the type, not the server's Content-Type.
 */
export async function fetchPhoto(url: string, timeoutMs = 10_000): Promise<PhotoInput | null> {
  const got = await fetchPhotoBytes(url, timeoutMs);
  return got ? { base64: got.bytes.toString("base64"), mediaType: got.mediaType } : null;
}

/**
 * The same fetch, as bytes: what the listing-photo address (lib/api/listing-photo.ts) hands the person's browser, with
 * its own, lower size cap. The analysis' cap is unchanged.
 */
export async function fetchPhotoBytes(url: string, timeoutMs = 10_000, maxBytes = MAX_BYTES): Promise<{ bytes: Buffer; mediaType: ImageMediaType } | null> {
  try {
    const res = await safeFetch(url, { headers: { "user-agent": UA, accept: "image/*,*/*;q=0.8" }, timeoutMs, maxBytes: Math.min(maxBytes, MAX_BYTES) });
    if (!res.ok || res.body.byteLength === 0) return null;
    const mediaType = sniffImage(res.body.subarray(0, 16));
    if (!mediaType) return null;
    return { bytes: res.body, mediaType };
  } catch {
    return null;
  }
}

/** Fetch many, keep order, drop failures. */
export async function fetchPhotos(urls: string[]): Promise<{ photos: PhotoInput[]; failed: string[] }> {
  const results = await Promise.all(urls.map((u) => fetchPhoto(u)));
  const photos: PhotoInput[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => (r ? photos.push(r) : failed.push(urls[i])));
  return { photos, failed };
}
