/**
 * Where the pictures are kept (2026-11-28, the owner's choice "Keep them with the deal"): each picture and the photo
 * it was made from, privately, under the person's own folder:
 *
 *   pictures/<userId>/<pictureId>/source.jpg   the person's photo of the room
 *   pictures/<userId>/<pictureId>/after.jpg    the picture, light-fixed and labelled (image.ts)
 *   pictures/<userId>/<pictureId>/meta.json    what it shows (room, mode, work) and when it was made
 *
 * The person's id is part of every key, so a picture can only be read through their own id (or by an admin naming
 * theirs): there is no listing and no public link. On Vercel the store is a private Vercel Blob store, reached either
 * with a read-write token (BLOB_READ_WRITE_TOKEN) or, as Vercel now connects a new store, with the project's own
 * identity (OIDC) and the store's id (BLOB_STORE_ID; the @vercel/blob library finds the identity itself). The local
 * stand and tests use a folder (FLIP_PICTURES_DIR). With none of these, pictures are off.
 */
import fs from "node:fs/promises";
import path from "node:path";

export interface PictureStorage {
  readonly kind: "blob" | "folder";
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** The bytes, or null when there is nothing under that key. */
  get(key: string): Promise<Uint8Array | null>;
  del(keys: string[]): Promise<void>;
  /** Every key under a prefix, with when it was stored. */
  list(prefix: string): Promise<{ key: string; uploadedAt: Date }[]>;
}

const OWNER = /^[A-Za-z0-9_-]{1,100}$/;
const PICTURE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export type PictureFile = "source" | "after" | "meta";

export const validOwner = (id: unknown): id is string => typeof id === "string" && OWNER.test(id);
export const validPictureId = (id: unknown): id is string => typeof id === "string" && PICTURE.test(id);

/** The key of one of a picture's files. Throws on an owner or picture id that could reach outside its folder. */
export function pictureKey(owner: string, pictureId: string, file: PictureFile): string {
  if (!validOwner(owner) || !validPictureId(pictureId)) throw new Error("bad picture key");
  return `pictures/${owner}/${pictureId}/${file === "meta" ? "meta.json" : `${file}.jpg`}`;
}

export const pictureKeys = (owner: string, pictureId: string) => (["source", "after", "meta"] as PictureFile[]).map((f) => pictureKey(owner, pictureId, f));

/** A folder on this machine (the stand, tests). */
export function folderStorage(dir: string): PictureStorage {
  const where = (key: string) => {
    const full = path.resolve(dir, key);
    if (!full.startsWith(path.resolve(dir) + path.sep)) throw new Error("bad picture key");
    return full;
  };
  return {
    kind: "folder",
    async put(key, body) {
      const full = where(key);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, body);
    },
    async get(key) {
      try {
        return new Uint8Array(await fs.readFile(where(key)));
      } catch {
        return null;
      }
    },
    async del(keys) {
      for (const key of keys) {
        await fs.rm(where(key), { force: true });
        // The picture's own folder goes when it is empty.
        await fs.rmdir(path.dirname(where(key))).catch(() => {});
      }
    },
    async list(prefix) {
      const out: { key: string; uploadedAt: Date }[] = [];
      const walk = async (rel: string) => {
        let entries: import("node:fs").Dirent[] = [];
        try {
          entries = await fs.readdir(where(rel), { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          const child = `${rel.replace(/\/$/, "")}/${e.name}`;
          if (e.isDirectory()) await walk(child);
          else out.push({ key: child, uploadedAt: (await fs.stat(where(child))).mtime });
        }
      };
      await walk(prefix.replace(/\/$/, ""));
      return out;
    },
  };
}

/**
 * A private Vercel Blob store. With a token, every call carries it; without one (a store connected through the
 * project's identity), the library signs in with the project's OIDC token and BLOB_STORE_ID by itself.
 */
export function blobStorage(token?: string): PictureStorage {
  const auth = token ? { token } : {};
  return {
    kind: "blob",
    async put(key, body, contentType) {
      const { put } = await import("@vercel/blob");
      await put(key, Buffer.from(body), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType, ...auth });
    },
    async get(key) {
      const { get } = await import("@vercel/blob");
      const res = await get(key, { access: "private", useCache: false, ...auth });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      return new Uint8Array(await new Response(res.stream).arrayBuffer());
    },
    async del(keys) {
      if (keys.length === 0) return;
      const { del } = await import("@vercel/blob");
      await del(keys, auth);
    },
    async list(prefix) {
      const { list } = await import("@vercel/blob");
      const out: { key: string; uploadedAt: Date }[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 20; page++) {
        const res = await list({ prefix, cursor, limit: 1000, ...auth });
        for (const b of res.blobs) out.push({ key: b.pathname, uploadedAt: new Date(b.uploadedAt) });
        if (!res.hasMore || !res.cursor) break;
        cursor = res.cursor;
      }
      return out;
    },
  };
}

/** The store in force, or null when pictures are not set up. */
export function pictureStorage(env: Record<string, string | undefined> = process.env): PictureStorage | null {
  const token = env.BLOB_READ_WRITE_TOKEN?.trim();
  if (token) return blobStorage(token);
  // A store connected through the project's identity: Vercel sets BLOB_STORE_ID and the library finds the identity.
  if (env.BLOB_STORE_ID?.trim()) return blobStorage();
  const dir = env.FLIP_PICTURES_DIR?.trim();
  if (dir) return folderStorage(dir);
  return null;
}
