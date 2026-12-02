/**
 * A person's own numbers over the API ("My numbers"): read them, save them, go back to the typical ones. Whose they
 * are is the session's person, never anything in the request: there is no id to send, so nobody can read or write
 * another person's.
 *
 *   GET    → { money, saved }            the person's numbers, or the typical ones with saved: false
 *   PUT    { money } → { money, saved }  checked field by field (lib/numbers/schema.ts); the first problem in words
 *   DELETE → { money, saved: false }     back to the typical numbers
 *
 * Saving changes no deal: a saved deal keeps the terms it was worked out with (DealResult.terms) until the person
 * works it again with their current numbers and saves that.
 */
import { TYPICAL_MONEY, standingMoney } from "@/lib/engine/money";
import { readMoney } from "@/lib/numbers/schema";
import { forgetNumbers, numbersOf, saveNumbers, type NumbersStore } from "@/lib/numbers/store";

export interface NumbersDeps {
  userId: () => Promise<string | null>;
  store: NumbersStore;
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
const MAX_BODY_CHARS = 20_000;

export function createNumbersHandlers(deps: NumbersDeps) {
  return {
    async GET(): Promise<Response> {
      const userId = await deps.userId();
      if (!userId) return json({ error: "Sign in to use the API." }, 401);
      return json(await numbersOf(userId, deps.store));
    },

    async PUT(req: Request): Promise<Response> {
      const userId = await deps.userId();
      if (!userId) return json({ error: "Sign in to use the API." }, 401);
      let body: unknown;
      try {
        const text = await req.text();
        if (text.length > MAX_BODY_CHARS) return json({ error: "Those numbers could not be read. Check the fields and try again." }, 400);
        body = JSON.parse(text);
      } catch {
        return json({ error: "Body must be JSON." }, 400);
      }
      const sent = body && typeof body === "object" && !Array.isArray(body) ? (body as { money?: unknown }).money : undefined;
      const read = readMoney(sent);
      if (!read.ok) return json({ error: read.error }, 400);
      // Standing numbers never carry what only one deal may say (lib/engine/money.ts standingMoney).
      read.money = standingMoney(read.money);
      try {
        await saveNumbers(userId, read.money, deps.store);
      } catch (err) {
        console.error("[numbers] could not be saved", err instanceof Error ? err.name : err);
        return json({ error: "Your numbers could not be saved on our side. Try again in a minute." }, 500);
      }
      return json({ money: read.money, saved: true });
    },

    async DELETE(): Promise<Response> {
      const userId = await deps.userId();
      if (!userId) return json({ error: "Sign in to use the API." }, 401);
      try {
        await forgetNumbers(userId, deps.store);
      } catch (err) {
        console.error("[numbers] could not be removed", err instanceof Error ? err.name : err);
        return json({ error: "Your numbers could not be reset on our side. Try again in a minute." }, 500);
      }
      return json({ money: TYPICAL_MONEY, saved: false });
    },
  };
}
