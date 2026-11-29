/**
 * The light fix (2026-11-28): the picture service tends to brighten and re-colour indoor rooms (a test of 45 pictures:
 * a dark bathroom up to half again brighter). So before anyone sees a picture, its light is set back to the photo's own:
 * per colour channel, the MEDIAN of new ÷ old over the whole picture, which reads the light on what the work did not
 * change (walls, ceiling, floor) as long as that is most of the picture, then every pixel is divided by it.
 *
 * Pure: arrays of pixels in, numbers out. The images are RGBA, row by row.
 */

export interface Pixels {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

/** A gain this far from 1 is not a light change but a different picture: it is held to this range. */
const MIN_GAIN = 0.5;
const MAX_GAIN = 2;
const OFFSET = 8;
const SAMPLES = 200_000;

function median(values: Float32Array): number {
  const s = Float32Array.from(values).sort();
  return s.length ? s[Math.floor(s.length / 2)] : 1;
}

/**
 * The gain per channel (red, green, blue) of `after` against `before`: how much brighter (above 1) or darker each
 * channel came out. The two pictures may differ in size; each sample of `after` is compared with the same spot of
 * `before`.
 */
export function medianGains(before: Pixels, after: Pixels): [number, number, number] {
  const n = after.width * after.height;
  const step = Math.max(1, Math.floor(n / SAMPLES));
  const count = Math.ceil(n / step);
  const ratios = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  let k = 0;
  for (let i = 0; i < n && k < count; i += step, k++) {
    const x = i % after.width;
    const y = Math.floor(i / after.width);
    const bx = Math.min(before.width - 1, Math.floor((x / after.width) * before.width));
    const by = Math.min(before.height - 1, Math.floor((y / after.height) * before.height));
    const a = i * 4;
    const b = (by * before.width + bx) * 4;
    for (let c = 0; c < 3; c++) ratios[c][k] = (after.data[a + c] + OFFSET) / (before.data[b + c] + OFFSET);
  }
  const clamp = (g: number) => Math.min(MAX_GAIN, Math.max(MIN_GAIN, Number.isFinite(g) ? g : 1));
  return [clamp(median(ratios[0].subarray(0, k))), clamp(median(ratios[1].subarray(0, k))), clamp(median(ratios[2].subarray(0, k)))];
}

/** Divide every pixel of `after` by the gains, in place: the picture with the photo's light. */
export function applyGains(after: Pixels, gains: [number, number, number]): void {
  const d = after.data;
  for (let i = 0; i < after.width * after.height; i++) {
    for (let c = 0; c < 3; c++) {
      const v = (d[i * 4 + c] + OFFSET) / gains[c] - OFFSET;
      d[i * 4 + c] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }
  }
}
