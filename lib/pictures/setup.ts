import { pictureAllowance, pictureLimitsFromEnv, type PictureAllowance } from "@/lib/usage/pictures";
import { prismaPictureStore } from "@/lib/usage/pictures-store";

export { picturesSetUp } from "./enabled";

/** Where a person's month of pictures stands; null when the database cannot say (the page still shows). */
export async function pictureMonth(userId: string): Promise<PictureAllowance | null> {
  try {
    return await pictureAllowance(prismaPictureStore, pictureLimitsFromEnv(), userId, new Date());
  } catch (err) {
    console.error("[pictures] could not read the month", err instanceof Error ? err.name : err);
    return null;
  }
}
