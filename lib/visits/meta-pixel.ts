/**
 * The Meta Pixel (2026-12-03, the owner: "set up the pixel For sign up, account"): which pixel, and when a signed-in
 * person counts as a new account to Meta (components/meta-pixel.tsx sends it as CompleteRegistration).
 *
 * No pixel id (NEXT_PUBLIC_META_PIXEL_ID unset, as on a preview or a laptop): no Meta code is loaded at all.
 */
export const META_PIXEL_ID = (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "").trim();

/** An account made within this long of the page seeing it is a sign-up (email form, Google, or the service's own form). */
export const JUST_MADE_MS = 15 * 60_000;

/** Was this account made just now? An account from the future (a skewed clock) counts too, up to the same window. */
export const justMade = (createdAt: Date | null | undefined, now: number) =>
  createdAt != null && Math.abs(now - createdAt.getTime()) <= JUST_MADE_MS;
