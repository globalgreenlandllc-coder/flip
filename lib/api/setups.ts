/**
 * PUT /api/v1/deals/setups: a person's three Find deals setups (lib/finder/setups.ts), saved as the form changes. Whose
 * they are is the session's person, never anything in the request: there is no id to send, so nobody can read or write
 * another person's.
 *
 *   PUT { zips, active, setups: [3] } → { saved: true }   checked field by field; the first problem in words
 *
 * Saving searches nothing, looks nothing up and opens no ZIP code: a setup is only what the form is filled in with.
 */
import { readSetups } from "@/lib/finder/setups";
import { saveSetups, type SetupsStore } from "@/lib/finder/setups-store";

export interface SetupsDeps {
  userId: () => Promise<string | null>;
  store: SetupsStore;
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
const MAX_BODY_CHARS = 4_000;

export function createSetupsHandlers(deps: SetupsDeps) {
  return {
    async PUT(req: Request): Promise<Response> {
      const userId = await deps.userId();
      if (!userId) return json({ error: "Sign in to use the API." }, 401);
      let body: unknown;
      try {
        const text = await req.text();
        if (text.length > MAX_BODY_CHARS) return json({ error: "The setups could not be read." }, 400);
        body = JSON.parse(text);
      } catch {
        return json({ error: "Body must be JSON." }, 400);
      }
      const read = readSetups(body);
      if (!read.ok) return json({ error: read.error }, 400);
      try {
        await saveSetups(userId, read.setups, deps.store);
      } catch (err) {
        console.error("[finder] the setups could not be saved", err instanceof Error ? err.name : err);
        return json({ error: "Your setups could not be saved on our side. Try again in a minute." }, 500);
      }
      return json({ saved: true });
    },
  };
}
