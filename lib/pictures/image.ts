/**
 * Turns what the picture service drew into what a person sees: its light set back to the photo's own (light.ts) and
 * its label burned in (label.ts), as a JPEG. This runs on the server before the picture is kept, so the only copy kept,
 * shown and downloaded is the fixed and labelled one.
 */
import jpeg from "jpeg-js";
import { applyGains, medianGains } from "./light";
import { burnLabel } from "./label";
import type { PictureMode } from "./prompt";

export const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** A JPEG's size without decoding it all (its start-of-frame marker). Null when it is not a JPEG that says. */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (!isJpeg(b)) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    i += 2 + len;
  }
  return null;
}

/**
 * The size to ask the picture service for: the photo's own shape, its long side 1536, both sides divisible by 16 (so
 * the picture can be laid exactly over the photo).
 */
export function pictureSize(width: number, height: number): string {
  const sixteen = (n: number) => Math.max(16, Math.round(n / 16) * 16);
  return width >= height ? `1536x${sixteen((1536 * height) / width)}` : `${sixteen((1536 * width) / height)}x1536`;
}

const decode = (b: Uint8Array) => jpeg.decode(b, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 512, maxResolutionInMP: 40 });

/**
 * Whether finishPicture can read this photo: decoded the same way, before the picture service is asked (and paid), so a
 * broken file is turned away for free. Cheap for the ≤1,600-pixel photos the browser sends.
 */
export function readableJpeg(b: Uint8Array): boolean {
  if (!isJpeg(b)) return false;
  try {
    const img = decode(b);
    return img.width > 0 && img.height > 0;
  } catch {
    return false;
  }
}

/** The picture as a person sees it: the photo's light, the label, JPEG. Throws when either image is not a readable JPEG. */
export function finishPicture(source: Uint8Array, drawn: Uint8Array, mode: PictureMode): { jpeg: Uint8Array; gains: [number, number, number]; width: number; height: number } {
  if (!isJpeg(source) || !isJpeg(drawn)) throw new Error("not a jpeg");
  const before = decode(source);
  const after = decode(drawn);
  const gains = medianGains(before, after);
  applyGains(after, gains);
  burnLabel(after, mode);
  const out = jpeg.encode({ data: after.data, width: after.width, height: after.height }, 86);
  return { jpeg: new Uint8Array(out.data), gains, width: after.width, height: after.height };
}
