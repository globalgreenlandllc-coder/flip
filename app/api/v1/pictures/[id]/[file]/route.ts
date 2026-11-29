import { auth, currentUser } from "@clerk/nextjs/server";
import { createPictureFileHandler } from "@/lib/api/pictures";
import { adminEmails, isAdmin } from "@/lib/admin/access";
import { pictureStorage } from "@/lib/pictures/storage";

const handler = createPictureFileHandler({
  userId: async () => (await auth()).userId,
  isAdmin: async () => isAdmin(await currentUser(), adminEmails()),
  storage: () => pictureStorage(),
});

/** GET /api/v1/pictures/<id>/<after|source>: one of the person's own pictures (lib/api/pictures.ts). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await ctx.params;
  return handler(req, id, file);
}
