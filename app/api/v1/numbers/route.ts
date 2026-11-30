import { auth } from "@clerk/nextjs/server";
import { createNumbersHandlers } from "@/lib/api/numbers";
import { prismaNumbers } from "@/lib/numbers/store";

/** GET, PUT and DELETE /api/v1/numbers: a person's own numbers ("My numbers"). What they do is in lib/api/numbers.ts; this file plugs in the real session and database. */
const handlers = createNumbersHandlers({ userId: async () => (await auth()).userId, store: prismaNumbers });

export const GET = handlers.GET;
export const PUT = handlers.PUT;
export const DELETE = handlers.DELETE;
