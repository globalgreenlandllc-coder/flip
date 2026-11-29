import { auth } from "@clerk/nextjs/server";
import { createListingPhotoHandler } from "@/lib/api/listing-photo";
import { countListingPhoto, listingPhotoKey } from "@/lib/pictures/listing-photo-store";
import { fetchPhotoBytes } from "@/lib/vision/fetch-photo";

export const dynamic = "force-dynamic";

/** GET /api/v1/pictures/listing-photo?u=&s=: a listing photo one of the person's analyses read (lib/api/listing-photo.ts). */
export const GET = createListingPhotoHandler({
  userId: async () => (await auth()).userId,
  now: () => new Date(),
  key: () => listingPhotoKey(),
  count: (userId, now) => countListingPhoto(userId, now),
  fetchPhoto: (url) => fetchPhotoBytes(url),
});
