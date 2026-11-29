/**
 * The call to OpenAI's picture editor (POST /v1/images/edits): the room's photo and the instruction in, one JPEG out.
 * Model gpt-image-2.6-flare by default (the owner's pick after a test of 45 pictures: as faithful as the alternative in
 * most comparisons, three times faster, the same price). OPENAI_BASE_URL points it at the stand's stand-in.
 *
 * A refusal about billing or quota stops pictures for everyone for a while (pause.ts): every later call would be
 * refused the same way.
 */
export const DEFAULT_PICTURE_MODEL = "gpt-image-2.6-flare";

export interface PictureSettings {
  key: string;
  baseUrl: string;
  model: string;
}

export function pictureSettings(env: Record<string, string | undefined> = process.env): PictureSettings | null {
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return null;
  const baseUrl = (env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = env.FLIP_PICTURE_MODEL?.trim() || DEFAULT_PICTURE_MODEL;
  return { key, baseUrl, model };
}

/**
 * Why no picture came back, and whether OpenAI may have charged for it:
 *   billing      the account cannot pay (insufficient quota, no credits): not charged; pictures pause for everyone.
 *   refused      a 400 or 422: the photo or the instruction was turned down; not charged; counted as a refusal.
 *   unavailable  any other error (429 rate limit, 5xx, a wrong key, a missing model) or never reached: not charged.
 *   unknown      no usable answer after the request went out (it timed out, or a 200 came back with no picture):
 *                it may have been drawn and charged, so it counts like a picture made.
 */
export type DrawResult =
  | { ok: true; jpeg: Uint8Array; inputTokens?: number; outputTokens?: number; ms: number }
  | { ok: false; kind: "billing" | "refused" | "unavailable" | "unknown"; detail: string; ms: number };

/**
 * Flare draws a picture in about 8 seconds; a picture not back in 40 is given up (and counted: it may still be drawn).
 * 40 leaves 20 of the route's 60 (app/api/v1/pictures/route.ts) for the photo checks, the light fix and label, and
 * keeping it, so a slow drawing that was paid for is not lost to the time limit.
 */
export const DRAW_TIMEOUT_MS = 40_000;

/** A request that never left this server: refused before it reached OpenAI, so it cannot have been charged. */
function neverSent(err: unknown): boolean {
  const code = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof code === "string" && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ECONNRESET_BEFORE_SEND"].includes(code);
}

/** Words OpenAI uses when the account cannot pay: insufficient_quota, billing_hard_limit_reached, "no credits"… */
export function isBillingError(status: number, body: unknown): boolean {
  const err = (body as { error?: { code?: unknown; type?: unknown; message?: unknown } } | null)?.error;
  const text = [err?.code, err?.type, err?.message].filter((v) => typeof v === "string").join(" ").toLowerCase();
  return status === 402 || /insufficient_quota|billing|quota|credit|payment/.test(text);
}

export async function drawPicture(settings: PictureSettings, photo: Uint8Array, prompt: string, size: string, fetchImpl: typeof fetch = fetch): Promise<DrawResult> {
  const started = Date.now();
  const form = new FormData();
  form.append("model", settings.model);
  form.append("image[]", new Blob([Buffer.from(photo)], { type: "image/jpeg" }), "photo.jpg");
  form.append("prompt", prompt);
  form.append("size", size);
  form.append("quality", "medium");
  form.append("output_format", "jpeg");
  form.append("output_compression", "90");
  form.append("n", "1");
  let res: Response;
  try {
    res = await fetchImpl(`${settings.baseUrl}/images/edits`, { method: "POST", headers: { Authorization: `Bearer ${settings.key}` }, body: form, signal: AbortSignal.timeout(DRAW_TIMEOUT_MS) });
  } catch (err) {
    // Never sent: not charged. Anything else (a timeout above all) may have been drawn: counted.
    return { ok: false, kind: neverSent(err) ? "unavailable" : "unknown", detail: err instanceof Error ? err.name : "network", ms: Date.now() - started };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const ms = Date.now() - started;
  if (!res.ok) {
    const detail = String((body as { error?: { message?: unknown } } | null)?.error?.message ?? `HTTP ${res.status}`).slice(0, 300);
    if (isBillingError(res.status, body)) return { ok: false, kind: "billing", detail, ms };
    // Only a 400 or 422 is the service turning down this photo or instruction (it counts toward the person's refusals);
    // anything else (a wrong key, a missing model, its own outage or rate limit) is RenoFlip's side, not the person's.
    return { ok: false, kind: res.status === 400 || res.status === 422 ? "refused" : "unavailable", detail, ms };
  }
  const data = (body as { data?: { b64_json?: unknown }[]; usage?: { input_tokens?: unknown; output_tokens?: unknown } } | null) ?? null;
  const b64 = data?.data?.[0]?.b64_json;
  // A 200 without a picture: OpenAI may have drawn (and charged for) one that did not arrive.
  if (typeof b64 !== "string" || b64.length === 0) return { ok: false, kind: "unknown", detail: "no picture in the answer", ms };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return { ok: true, jpeg: new Uint8Array(Buffer.from(b64, "base64")), inputTokens: num(data?.usage?.input_tokens), outputTokens: num(data?.usage?.output_tokens), ms };
}
