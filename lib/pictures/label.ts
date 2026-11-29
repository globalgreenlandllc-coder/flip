/**
 * The label every AI picture carries in its own pixels, so a downloaded or shared copy says what it is: "AI concept"
 * on a renovation, "AI concept · virtually staged" on a staged room (a listing that uses a staged photo must say so).
 * Drawn bottom-left on a dark plate, sized to the picture.
 *
 * Pure: RGBA pixels in place.
 */
import { LABEL_MASKS } from "./label-masks";
import type { Pixels } from "./light";
import type { PictureMode } from "./prompt";

let decoded: Partial<Record<PictureMode, Uint8Array>> = {};

function mask(mode: PictureMode): { w: number; h: number; a: Uint8Array } {
  const m = LABEL_MASKS[mode];
  if (!decoded[mode]) decoded = { ...decoded, [mode]: Uint8Array.from(Buffer.from(m.data, "base64")) };
  return { w: m.w, h: m.h, a: decoded[mode]! };
}

/** Where the label is drawn, for tests: the plate's box in the picture's pixels. */
export function labelBox(width: number, height: number, mode: PictureMode): { x: number; y: number; w: number; h: number; scale: number } {
  const m = mask(mode);
  // The text about 4% of the picture's height (at least 14 px), never wider than 70% of it.
  const scale = Math.min(Math.max(14, height * 0.042) / m.h, (width * 0.7) / m.w);
  const pad = Math.round(m.h * scale * 0.35);
  const w = Math.round(m.w * scale) + pad * 2;
  const h = Math.round(m.h * scale) + pad;
  const margin = Math.round(Math.max(8, height * 0.025));
  return { x: margin, y: height - margin - h, w, h, scale };
}

export function burnLabel(img: Pixels, mode: PictureMode): void {
  const m = mask(mode);
  const box = labelBox(img.width, img.height, mode);
  const pad = Math.round(m.h * box.scale * 0.35);
  const d = img.data;
  for (let y = Math.max(0, box.y); y < Math.min(img.height, box.y + box.h); y++) {
    for (let x = Math.max(0, box.x); x < Math.min(img.width, box.x + box.w); x++) {
      const i = (y * img.width + x) * 4;
      // The plate: the picture darkened to about a quarter, so the white text reads on any background.
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * 0.28 + 16 * 0.72);
      // The text: the mask sampled at this spot.
      const mx = Math.floor((x - box.x - pad) / box.scale);
      const my = Math.floor((y - box.y - pad / 2) / box.scale);
      if (mx < 0 || my < 0 || mx >= m.w || my >= m.h) continue;
      const alpha = m.a[my * m.w + mx] / 255;
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * (1 - alpha) + 255 * alpha);
    }
  }
}
