import { after } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createSupportHandlers } from "@/lib/api/support";
import { accountContext, readAndKeep, supportStore } from "@/lib/support/server";

/**
 * POST /api/v1/support: a signed-in person's message from Contact us, kept as a ticket (lib/api/support.ts has what it
 * does; this file plugs in the real session and database). The AI reading for the admins runs after the answer has
 * gone out (lib/support/server.ts readAndKeep, which never throws).
 */
const handlers = createSupportHandlers({
  userId: async () => (await auth()).userId,
  store: supportStore,
  account: accountContext,
  afterKept: (ticket) => after(async () => void (await readAndKeep(ticket.id))),
});

export const POST = handlers.POST;
