import { after } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createPictureHandler } from "@/lib/api/pictures";
import { cleanupOldPictures } from "@/lib/pictures/cleanup";
import { attachPictureToDeal, picturesKeptByDeals } from "@/lib/pictures/deal-pictures";
import { drawPicture, pictureSettings } from "@/lib/pictures/openai";
import { pausePictures, picturesPausedUntil } from "@/lib/pictures/pause";
import { pictureStorage } from "@/lib/pictures/storage";
import { pictureLimitsFromEnv } from "@/lib/usage/pictures";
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
  limits: () => pictureLimitsFromEnv(),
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
