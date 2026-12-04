import { auth } from "@clerk/nextjs/server";
import { createSupportHandlers } from "@/lib/api/support";
import { accountContext, supportStore } from "@/lib/support/server";

/** POST /api/v1/support/seen: the person has looked at the answers to their messages (lib/api/support.ts SEEN). */
const handlers = createSupportHandlers({ userId: async () => (await auth()).userId, store: supportStore, account: accountContext });

export const POST = handlers.SEEN;
