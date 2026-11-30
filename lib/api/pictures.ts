/**
 * POST /api/v1/pictures: an "after" picture of one room (2026-11-28). The person sends the room's photo (or names one
 * kept with an earlier picture), the room, and either the work their plan chose for the room's lines or "stage". In
 * order: who is asking; whether pictures are set up and not paused; the input (the photo is decoded here, so a broken
 * file is turned away before anything is paid for); the allowance (before anything is asked of the picture service);
 * the drawing; the light fix and label (lib/pictures/image.ts); keeping it (storage); and, for a saved deal, adding it
 * to the deal. Each new picture request also clears the person's week-old pictures no saved deal keeps
 * (lib/pictures/cleanup.ts), after the answer is sent.
 *
 * The instruction to the picture service is built only from fixed wording (lib/pictures/prompt.ts): the room's kind and
 * its lines' work are checked against fixed lists here, and no free text from the browser reaches it. The room's name
 * is kept with the picture for the screen, never sent.
 *
 * Counting: a picture the service may have charged for counts toward the person's month and today's total, even when
 * none came back (it timed out, or the answer had no picture), and the person is told so. Only answers the service
 * does not charge for are free: its own outage or rate limit, a connection never made, and billing trouble on
 * RenoFlip's account (which pauses pictures for everyone). A photo the service refuses to draw is free but counted:
 * after a few in a day, the person's pictures pause until tomorrow. GET /api/v1/pictures/<id>/<after|source> reads one back, the person's own only
 * (an admin may name another's).
 *
 * An answer that is not a picture says, with its words, whether the same request is worth sending again (`again`:
 * the service was busy, slow or sent nothing usable): the screen offers "Try again" only then. A photo the service
 * refuses, a month used up, pictures paused and a request that cannot be read are not: sending them again changes
 * nothing. Two of those are about the photo itself and say so (`why`: "refused", the service would not draw it;
 * "photo", it could not be read), so the screen stops offering that photo instead of walking the person into the
 * three-refusals pause.
 *
 * GET /api/v1/pictures lists the person's pictures of the last quarter of an hour, with the month's count: what a
 * screen asks after a request whose answer never arrived (the connection dropped), before it draws again a picture
 * that may already be there. PUT /api/v1/pictures { id, dealId } adds one of the person's pictures to one of their
 * saved deals: for a picture that was asked for before the result was saved and landed after.
 *
 * Everything outside is passed in (deps), so tests run it with a list, a folder and a stand-in.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { buildPicturePrompt, drawableLines, pictureSignature, type PictureLine, type PictureMode } from "../pictures/prompt";
import { finishPicture, isJpeg, jpegSize, pictureSize, readableJpeg } from "../pictures/image";
import { pictureKey, pictureKeys, validPictureId, type PictureStorage } from "../pictures/storage";
import type { DrawResult, PictureSettings } from "../pictures/openai";
import type { PhotoFrom } from "../pictures/listing-photo";
import { admitPicture, allowanceOf, pictureAllowance, type PictureAllowance, type PictureKind, type PictureLimits, type PictureStore } from "../usage/pictures";
import type { PayloadChange } from "./deal-payload";

/** What a deal keeps about each of its pictures (in its payload JSON: no schema change). */
export interface PictureRef {
  id: string;
  /** The room's name as the photo reading gave it ("Kitchen", "Front exterior"). */
  room: string;
  kind: RoomKindName;
  mode: PictureMode;
  /** The same picture: the same room, mode and work (pictureSignature). */
  signature: string;
  /** The work it shows, in words ("Kitchen: replace · Floors: replace"), or "Staged". */
  work: string;
  madeAt: string;
  /** Whose photo it was made from: the person's own, the listing's, or one at a photo link they gave. Absent: their own (every picture before 2026-11-29). */
  photo?: PhotoFrom;
  /**
   * Which photo it was made from ("upload:<n>", "added:<id>" for one added in the room view, or the photo's address):
   * the same work on another photo of the room is another picture. Absent: before 2026-11-29, matched to any photo.
   */
  photoKey?: string;
}

/** A photo's key as a picture keeps it (see PictureRef.photoKey). */
const PHOTO_KEY = /^(?:upload:\d{1,2}|added:[a-z0-9]{1,40}|https?:\/\/\S{1,2000})$/;

const ROOM_KINDS = ["kitchen", "bathroom", "living", "dining", "bedroom", "basement", "exterior", "garage", "laundry", "other"] as const;
type RoomKindName = (typeof ROOM_KINDS)[number];
const LINE_KEYS = ["kitchen", "baths", "flooring", "paint", "exterior", "landscaping", "windows", "roof", "electrical", "plumbing", "hvac", "basement"] as const;
/** About 2.6 MB of JPEG: a phone photo resized in the browser is far below. */
const MAX_PHOTO_BASE64 = 3_600_000;
const MAX_PICTURES_PER_DEAL = 60;

const RequestSchema = z.strictObject({
  roomKind: z.enum(ROOM_KINDS),
  roomLabel: z.string().trim().min(1).max(80),
  mode: z.enum(["renovate", "stage"]),
  lines: z.array(z.strictObject({ key: z.enum(LINE_KEYS), work: z.enum(["refresh", "replace", "required"]) })).max(12).default([]),
  photo: z.string().max(MAX_PHOTO_BASE64).optional(),
  from: z.string().max(60).optional(),
  /** Whose photo it is, as the room view says (a label for the picture's "before"; the photo itself is checked as any). */
  photoFrom: z.enum(["own", "listing", "link"]).optional(),
  photoKey: z.string().regex(PHOTO_KEY).optional(),
  dealId: z.string().min(1).max(100).optional(),
});

export const PictureRefSchema = z.strictObject({
  id: z.string().refine(validPictureId),
  room: z.string().min(1).max(80),
  kind: z.enum(ROOM_KINDS),
  mode: z.enum(["renovate", "stage"]),
  signature: z.string().max(400),
  work: z.string().max(400),
  madeAt: z.string().max(40),
  photo: z.enum(["own", "listing", "link"]).optional(),
  photoKey: z.string().regex(PHOTO_KEY).optional(),
});

/** The refs a deal may keep: those that read as refs, at most 60. Anything else is dropped, not stored. */
export function cleanPictureRefs(value: unknown): PictureRef[] {
  if (!Array.isArray(value)) return [];
  const out: PictureRef[] = [];
  for (const v of value.slice(0, MAX_PICTURES_PER_DEAL)) {
    const r = PictureRefSchema.safeParse(v);
    if (r.success && !out.some((o) => o.id === r.data.id)) out.push(r.data);
  }
  return out;
}

/** A deal's payload text may not grow past this (as app/app/deals/actions.ts holds every save to). */
const MAX_PAYLOAD_CHARS = 900_000;

/**
 * A picture added to a deal's payload text (its `pictures`, the last 60 kept); the text itself when the picture is
 * already there. The change lib/api/deal-payload.ts applies, so two pictures landing at once are both kept.
 */
export function withPicture(text: string, ref: PictureRef): PayloadChange {
  let payload: { pictures?: unknown };
  try {
    payload = JSON.parse(text) as { pictures?: unknown };
  } catch {
    return { ok: false, why: "unreadable" };
  }
  if (payload === null || typeof payload !== "object") return { ok: false, why: "unreadable" };
  const have = cleanPictureRefs(payload.pictures);
  if (have.some((r) => r.id === ref.id)) return { ok: true, next: text };
  const next = JSON.stringify({ ...payload, pictures: cleanPictureRefs([...have, ref].slice(-MAX_PICTURES_PER_DEAL)) });
  return next.length > MAX_PAYLOAD_CHARS ? { ok: false, why: "too large" } : { ok: true, next };
}

const WORD: Record<string, string> = { refresh: "refresh", replace: "replace", required: "required work" };
const LINE_NAME: Record<string, string> = { kitchen: "Kitchen", baths: "Bathrooms", flooring: "Floors", paint: "Paint", exterior: "Outside", landscaping: "Yard", windows: "Windows", roof: "Roof", basement: "Basement" };
export const workWords = (mode: PictureMode, lines: PictureLine[]) => (mode === "stage" ? "Staged" : lines.map((l) => `${LINE_NAME[l.key] ?? l.key}: ${WORD[l.work]}`).join(" · "));

export interface PictureDeps {
  userId(): Promise<string | null>;
  now(): Date;
  storage(): PictureStorage | null;
  settings(): PictureSettings | null;
  usage: PictureStore;
  limits(): PictureLimits;
  draw(settings: PictureSettings, photo: Uint8Array, prompt: string, size: string): Promise<DrawResult>;
  pausedUntil(now: Date): Promise<Date | null>;
  pause(now: Date, reason: string): Promise<void>;
  /** Add a ref to one of the person's own saved deals; false when it is not theirs or cannot be added. */
  attachToDeal(userId: string, dealId: string, ref: PictureRef): Promise<boolean>;
  /** Delete the person's old pictures no saved deal keeps (lib/pictures/cleanup.ts). Best effort: a failure is only logged. */
  cleanup(userId: string, now: Date): Promise<unknown>;
  /** Run a task after the answer is sent (next/server `after`), so it takes nothing from the picture's own time. */
  later(task: () => Promise<unknown>): void;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export function createPictureHandler(deps: PictureDeps) {
  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to make pictures." }, 401);
    const now = deps.now();
    const storage = deps.storage();
    const settings = deps.settings();
    if (!storage || !settings) return json({ error: "AI pictures are not set up on this site yet." }, 503);
    const pausedUntil = await deps.pausedUntil(now).catch(() => null);
    if (pausedUntil) return json({ error: "AI pictures are paused for a while: the picture service turned RenoFlip away. The numbers work as before; try pictures again later." }, 503);

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: "That request could not be read." }, 400);
    }
    const parsed = RequestSchema.safeParse(raw);
    if (!parsed.success) return json({ error: "That request could not be read." }, 400);
    const input = parsed.data;
    const lines = drawableLines(input.roomKind, input.lines as PictureLine[]);
    const prompt = buildPicturePrompt({ kind: input.roomKind, mode: input.mode, lines });
    if (!prompt) return json({ error: "Your plan does no work this picture could show in this room. Choose Refresh or Replace for one of its lines first." }, 400);

    // The photo: sent now, or the one kept with an earlier picture of this person's.
    let photo: Uint8Array | null = null;
    if (input.from) {
      if (!validPictureId(input.from)) return json({ error: "That photo could not be found." }, 404);
      photo = await storage.get(pictureKey(userId, input.from, "source"));
      if (!photo) return json({ error: "That photo is no longer kept. Add a photo of the room to picture it again." }, 404);
    } else if (input.photo) {
      photo = new Uint8Array(Buffer.from(input.photo, "base64"));
    }
    if (!photo || photo.length === 0) return json({ error: "Add the room's photo first." }, 400);
    const size = jpegSize(photo);
    if (!isJpeg(photo) || !size || size.width < 64 || size.height < 64 || size.width > 6000 || size.height > 6000 || !readableJpeg(photo)) return json({ error: "That photo could not be read. Use a JPEG photo of the room.", why: "photo" }, 400);

    // The person's week-old unsaved pictures are cleared on each new request (no scheduled job), after the answer is
    // sent, so the listing and the database look take nothing from the picture's own time.
    deps.later(() => deps.cleanup(userId, now).catch((err) => console.error("[pictures] cleanup failed", err instanceof Error ? err.name : err)));

    const kind: PictureKind = input.mode === "stage" ? "stage" : "picture";
    const gate = await admitPicture(deps.usage, deps.limits(), { userId, kind, at: now });
    if (!gate.ok) {
      const allowance = await pictureAllowance(deps.usage, deps.limits(), userId, now).catch(() => null);
      return json({ error: gate.message, limit: gate.reason, allowance }, 429, { "retry-after": String(gate.retryAfterSeconds) });
    }

    const drawn = await deps.draw(settings, photo, prompt, pictureSize(size.width, size.height));
    if (!drawn.ok) {
      console.error("[pictures] not drawn", drawn.kind, drawn.detail);
      if (drawn.kind === "unknown") {
        // It may have been drawn and charged for (a timeout, or an answer with no picture): it counts, and the person is told.
        await deps.usage.finish(gate.runId, { status: "failed", model: settings.model, ms: drawn.ms }).catch(() => {});
        const allowance = await pictureAllowance(deps.usage, deps.limits(), userId, now).catch(() => null);
        return json({ error: "The picture service took too long or sent no picture back. It may still have charged for the drawing, so this try counts toward your month.", allowance, again: true }, 502);
      }
      if (drawn.kind === "refused") {
        await deps.usage.finish(gate.runId, { status: "refused", model: settings.model, ms: drawn.ms }).catch(() => {});
        return json({ error: "The picture service would not draw this photo. Nothing was counted toward your month; try another photo of the room.", why: "refused" }, 502);
      }
      await deps.usage.finish(gate.runId, { status: "free", model: settings.model, ms: drawn.ms }).catch(() => {});
      if (drawn.kind === "billing") {
        await deps.pause(now, drawn.detail).catch(() => {});
        console.error("[pictures] the picture service refused for billing; pictures paused", drawn.detail);
        return json({ error: "AI pictures are paused for a while: the picture service turned RenoFlip away. The numbers work as before; try pictures again later." }, 503);
      }
      return json({ error: "The picture service is busy or down right now. Nothing was counted; try again in a few minutes.", again: true }, 502);
    }

    let finished: ReturnType<typeof finishPicture>;
    try {
      finished = finishPicture(photo, drawn.jpeg, input.mode);
    } catch {
      // Drawn and paid for, but not something RenoFlip can show: it counts, and the person is told.
      await deps.usage.finish(gate.runId, { status: "failed", model: settings.model, inputTokens: drawn.inputTokens, outputTokens: drawn.outputTokens, ms: drawn.ms }).catch(() => {});
      const allowance = await pictureAllowance(deps.usage, deps.limits(), userId, now).catch(() => null);
      return json({ error: "The picture came back in a form RenoFlip cannot show. The picture service charged for it, so this try counts toward your month.", allowance, again: true }, 502);
    }

    const id = randomUUID();
    const ref: PictureRef = { id, room: input.roomLabel, kind: input.roomKind, mode: input.mode, signature: pictureSignature(input.mode, lines), work: workWords(input.mode, lines), madeAt: now.toISOString(), ...(input.photoFrom && input.photoFrom !== "own" ? { photo: input.photoFrom } : {}), ...(input.photoKey ? { photoKey: input.photoKey } : {}) };
    try {
      await storage.put(pictureKey(userId, id, "source"), photo, "image/jpeg");
      await storage.put(pictureKey(userId, id, "after"), finished.jpeg, "image/jpeg");
      await storage.put(pictureKey(userId, id, "meta"), new TextEncoder().encode(JSON.stringify({ ...ref, model: settings.model, gains: finished.gains })), "application/json");
    } catch (err) {
      await deps.usage.finish(gate.runId, { status: "failed", model: settings.model, inputTokens: drawn.inputTokens, outputTokens: drawn.outputTokens, ms: drawn.ms }).catch(() => {});
      await storage.del(pictureKeys(userId, id)).catch(() => {});
      console.error("[pictures] could not keep the picture", err instanceof Error ? err.name : err);
      const allowance = await pictureAllowance(deps.usage, deps.limits(), userId, now).catch(() => null);
      return json({ error: "The picture was drawn but could not be kept. The picture service charged for it, so this try counts toward your month.", allowance, again: true }, 502);
    }
    await deps.usage.finish(gate.runId, { status: "ok", model: settings.model, inputTokens: drawn.inputTokens, outputTokens: drawn.outputTokens, ms: drawn.ms }).catch(() => {});

    const attached = input.dealId ? await deps.attachToDeal(userId, input.dealId, ref).catch(() => false) : false;
    const allowance: PictureAllowance | null = await pictureAllowance(deps.usage, deps.limits(), userId, now).catch(() => allowanceOf(deps.limits(), { picture: 0, stage: 0 }, now));
    return json({ picture: ref, attached, allowance });
  };
}

export interface PictureFileDeps {
  userId(): Promise<string | null>;
  isAdmin(): Promise<boolean>;
  storage(): PictureStorage | null;
}

/** GET /api/v1/pictures/<id>/<after|source>[?owner=<userId>][&download=1]: the person's own picture, or an admin's look at another's. */
export function createPictureFileHandler(deps: PictureFileDeps) {
  return async function GET(req: Request, id: string, file: string): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to see pictures." }, 401);
    const storage = deps.storage();
    if (!storage || !validPictureId(id) || (file !== "after" && file !== "source")) return new Response("Not found", { status: 404 });
    const url = new URL(req.url);
    const asked = url.searchParams.get("owner");
    const owner = asked && asked !== userId ? ((await deps.isAdmin()) ? asked : null) : userId;
    if (!owner) return new Response("Not found", { status: 404 });
    // "It is not there" (404: deleted, or never was) is told apart from "it could not be read just now" (503): a screen
    // that takes the second for the first would call a picture gone and offer to draw, and count, it again.
    let bytes: Uint8Array | null = null;
    try {
      bytes = await storage.get(pictureKey(owner, id, file));
    } catch (err) {
      console.error("[pictures] could not read a picture", err instanceof Error ? err.name : err);
      return new Response("The picture could not be read just now.", { status: 503, headers: { "cache-control": "no-store", "retry-after": "5" } });
    }
    if (!bytes) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    const headers: Record<string, string> = { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" };
    if (url.searchParams.get("download") === "1") headers["content-disposition"] = `attachment; filename="renoflip-${file === "after" ? "ai-concept" : "photo"}-${id.slice(0, 8)}.jpg"`;
    return new Response(Buffer.from(bytes), { status: 200, headers });
  };
}

/** A picture's ref as kept in its own file (with what it was drawn with: only the ref is read back). Null when the file is not one. */
function refFromMeta(bytes: Uint8Array | null): PictureRef | null {
  if (!bytes) return null;
  try {
    const meta = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const ref = PictureRefSchema.safeParse(Object.fromEntries(Object.entries(meta).filter(([k]) => k !== "model" && k !== "gains")));
    return ref.success ? ref.data : null;
  } catch {
    return null;
  }
}

export interface PictureRecentDeps {
  userId(): Promise<string | null>;
  now(): Date;
  storage(): PictureStorage | null;
  usage: PictureStore;
  limits(): PictureLimits;
}

/** "Just now" for a screen whose request lost its answer: the last quarter of an hour, by the server's own clock, and a dozen pictures at most. */
export const RECENT_PICTURE_MINUTES = 15;
const RECENT_MAX = 12;

/**
 * GET /api/v1/pictures: the person's own pictures made in the last quarter of an hour (newest first, a dozen at most),
 * and where their month stands. Nothing is drawn and nothing is counted. The window is the server's clock's, never the
 * browser's.
 */
export function createPictureRecentHandler(deps: PictureRecentDeps) {
  return async function GET(): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to see pictures." }, 401);
    const storage = deps.storage();
    if (!storage) return json({ error: "AI pictures are not set up on this site yet." }, 503);
    const now = deps.now();
    const since = now.getTime() - RECENT_PICTURE_MINUTES * 60_000;
    const pictures: PictureRef[] = [];
    try {
      const metas = (await storage.list(`pictures/${userId}/`)).filter((f) => f.key.endsWith("/meta.json") && f.uploadedAt.getTime() >= since);
      metas.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
      for (const f of metas.slice(0, RECENT_MAX)) {
        const ref = refFromMeta(await storage.get(f.key));
        if (ref && f.key === pictureKey(userId, ref.id, "meta")) pictures.push(ref);
      }
    } catch (err) {
      console.error("[pictures] could not list pictures", err instanceof Error ? err.name : err);
      return json({ error: "Your pictures could not be read just now." }, 503);
    }
    const allowance = await pictureAllowance(deps.usage, deps.limits(), userId, now).catch(() => null);
    return json({ pictures, allowance });
  };
}

export interface PictureAttachDeps {
  userId(): Promise<string | null>;
  storage(): PictureStorage | null;
  attachToDeal(userId: string, dealId: string, ref: PictureRef): Promise<boolean>;
}

const AttachSchema = z.strictObject({ id: z.string().refine(validPictureId), dealId: z.string().min(1).max(100) });

/**
 * PUT /api/v1/pictures { id, dealId }: add one of the person's own pictures to one of their own saved deals. The ref
 * is read from the picture's own file (nothing the browser says about it is taken), and the deal must be theirs.
 */
export function createPictureAttachHandler(deps: PictureAttachDeps) {
  return async function PUT(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to keep pictures." }, 401);
    const storage = deps.storage();
    if (!storage) return json({ error: "AI pictures are not set up on this site yet." }, 503);
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: "That request could not be read." }, 400);
    }
    const parsed = AttachSchema.safeParse(raw);
    if (!parsed.success) return json({ error: "That request could not be read." }, 400);
    let ref: PictureRef | null;
    try {
      ref = refFromMeta(await storage.get(pictureKey(userId, parsed.data.id, "meta")));
    } catch {
      return json({ error: "That picture could not be read just now.", again: true }, 503);
    }
    if (!ref || ref.id !== parsed.data.id) return json({ error: "That picture could not be found." }, 404);
    const attached = await deps.attachToDeal(userId, parsed.data.dealId, ref).catch(() => false);
    return attached ? json({ attached: true }) : json({ error: "The picture could not be added to that deal." }, 404);
  };
}
