import { auth } from "@clerk/nextjs/server";
import { createSetupsHandlers } from "@/lib/api/setups";
import { prismaSetups } from "@/lib/finder/setups-store";

/** PUT /api/v1/deals/setups: a person's three Find deals setups. What it does is in lib/api/setups.ts; this file plugs in the real session and database. */
const handlers = createSetupsHandlers({ userId: async () => (await auth()).userId, store: prismaSetups });

export const PUT = handlers.PUT;
