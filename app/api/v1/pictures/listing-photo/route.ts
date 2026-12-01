import { after } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createListingPhotoHandler, LISTING_PHOTO_MAX_BYTES } from "@/lib/api/listing-photo";
import { countListingPhoto, listingPhotoKey, sweepListingPhotoCounts } from "@/lib/pictures/listing-photo-store";
import { fetchPhotoBytes } from "@/lib/vision/fetch-photo";

export const dynamic = "force-dynamic";

/** GET /api/v1/pictures/listing-photo?u=&s=: a listing photo one of the person's analyses read (lib/api/listing-photo.ts). */
export const GET = createListingPhotoHandler({
  userId: async () => (await auth()).userId,
  now: () => new Date(),
  key: (fresh) => listingPhotoKey({ fresh }),
  count: (userId, now, kind) => countListingPhoto(userId, now, kind),
  fetchPhoto: (url) => fetchPhotoBytes(url, 10_000, LISTING_PHOTO_MAX_BYTES),
  sweep: (now) => sweepListingPhotoCounts(now),
  later: (task) => after(task),
});
