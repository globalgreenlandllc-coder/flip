/** How long a picture made on a result that is never saved is kept (lib/pictures/cleanup.ts). No imports: the screen reads it too. */
export const KEEP_UNSAVED_DAYS = 7;

/**
 * How long a picture can still be being drawn after it was asked for: the picture address runs for 60 seconds at most
 * (app/api/v1/pictures/route.ts maxDuration), and ten more for the clocks. A picture "started" longer ago than this is
 * not being drawn any more. A screen whose request lost its answer waits this long at most for it to land.
 */
export const STILL_DRAWING_SECONDS = 70;
