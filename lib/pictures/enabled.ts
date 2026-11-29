/**
 * Whether AI pictures are set up on this site: a store to keep them (BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID on Vercel,
 * FLIP_PICTURES_DIR on the stand) and a key for the picture service (OPENAI_API_KEY). Reads only the environment, no database, so the landing
 * page can ask it to say pictures exist only when they do.
 */
import { pictureSettings } from "./openai";
import { pictureStorage } from "./storage";

export const picturesSetUp = (env: Record<string, string | undefined> = process.env) => pictureStorage(env) !== null && pictureSettings(env) !== null;
