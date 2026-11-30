import { after } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createPictureAttachHandler, createPictureHandler, createPictureRecentHandler } from "@/lib/api/pictures";
import { cleanupOldPictures } from "@/lib/pictures/cleanup";
import { attachPictureToDeal, picturesKeptByDeals } from "@/lib/pictures/deal-pictures";
import { drawPicture, pictureSettings } from "@/lib/pictures/openai";
import { pausePictures, picturesPausedUntil } from "@/lib/pictures/pause";
import { pictureStorage } from "@/lib/pictures/storage";
import { countPictureAsk, sweepPictureAskCounts } from "@/lib/pictures/listing-photo-store";
import { myPictureLimits } from "@/lib/billing/me";
import { prismaPictureStore } from "@/lib/usage/pictures-store";

// The picture service takes about 8 seconds; a slow answer is cut off at 40 (lib/pictures/openai.ts), leaving 20 of
// these 60 for the photo checks, the light fix and label, and keeping it. The week-old cleanup runs after the answer.
export const maxDuration = 60;

/** POST /api/v1/pictures. What it accepts and does is in lib/api/pictures.ts; this file plugs in the real session, database, storage and picture service. */
export const POST = createPictureHandler({
  userId: async () => (await auth()).userId,
  now: () => new Date(),
  storage: () => pictureStorage(),
  settings: () => pictureSettings(),
  usage: prismaPictureStore,
  // The free plan's pictures, or a subscriber's in their own billing month (lib/billing/allowance.ts), from the plan as
  // stored: Stripe is never asked here, so a slow Stripe cannot eat into the 60 seconds a drawing has (plan-read.ts).
  limits: (userId) => myPictureLimits(userId),
  draw: (settings, photo, prompt, size) => drawPicture(settings, photo, prompt, size),
  pausedUntil: picturesPausedUntil,
  pause: pausePictures,
  attachToDeal: attachPictureToDeal,
  later: (task) => after(task),
  cleanup: async (userId, now) => {
    const storage = pictureStorage();
    return storage ? cleanupOldPictures(storage, userId, now, (ids) => picturesKeptByDeals(userId, ids)) : [];
  },
});

/** Looking up and adding pictures, capped per person per minute (lib/api/pictures.ts PICTURE_ASKS_PER_MINUTE). */
const cap = { count: countPictureAsk, sweep: sweepPictureAskCounts, later: (task: () => Promise<unknown>) => after(task) };

/** GET /api/v1/pictures: the person's pictures of the rooms and photos named, their month, and how many are being drawn (lib/api/pictures.ts). */
const recent = createPictureRecentHandler({
  userId: async () => (await auth()).userId,
  now: () => new Date(),
  storage: () => pictureStorage(),
  usage: prismaPictureStore,
  // The same limits the drawing counts with, from the plan as stored (no Stripe).
  limits: (userId) => myPictureLimits(userId),
  cap,
});
export const GET = (req: Request) => recent(req);

/** PUT /api/v1/pictures { id, dealId }: add one of the person's pictures to one of their saved deals (lib/api/pictures.ts). */
export const PUT = createPictureAttachHandler({
  userId: async () => (await auth()).userId,
  now: () => new Date(),
  storage: () => pictureStorage(),
  attachToDeal: attachPictureToDeal,
  cap,
});
