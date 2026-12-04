/**
 * Contact us over the API (2026-12-03): a signed-in person sends a message, which becomes a ticket the admins see on
 * Admin → Messages. Whose it is is the session's person, never anything in the request: there is no id to send, so
 * nobody can write as, or read, another person.
 *
 *   POST /api/v1/support       { kind, message, details?, context? } → 201 { ticket }   (200 { ticket, same: true } for a
 *                              second send of the same words within ten minutes)
 *   POST /api/v1/support/seen  → { seen }   the person has looked at their answers
 *
 * The ticket is kept first; the AI reading for the admins (lib/support/reading.ts) is started after the answer has
 * gone out, so that the person never waits on it and a reading that fails loses nothing.
 *
 * What the browser sends as `context` is read as a stranger's (lib/support/context.ts readClientContext), and left
 * off altogether when the person unticked "send these details" (`details: false`).
 */
import { EMPTY_CLIENT, readClientContext, ticketContext, urgencySigns, type AccountContext } from "@/lib/support/context";
import type { SupportStore, TicketRow } from "@/lib/support/store";
import { STATUS_FOR_PERSON, isKind, isStatus, limitProblem, readMessage, sameAsLast, ticketNumber, urgencyByRules, type Kind } from "@/lib/support/ticket";

export interface SupportDeps {
  userId: () => Promise<string | null>;
  store: SupportStore;
  /** What the server knows of the account (plan, device, runs that did not finish). Never throws: what cannot be read is left out. */
  account: (userId: string, req: Request) => Promise<AccountContext>;
  /** Called once a new ticket is kept: starts the AI reading without making the person wait. */
  afterKept?: (ticket: TicketRow) => void;
  now?: () => Date;
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
const MAX_BODY_CHARS = 40_000;
const DAY_MS = 86_400_000;

/** What a person may see of their own ticket: never how it was sorted, the AI reading, the admins' note or the details kept with it. */
export interface MyTicket {
  id: number;
  number: string;
  createdAt: string;
  kind: Kind | null;
  message: string;
  /** In the words for the person (lib/support/ticket.ts STATUS_FOR_PERSON). */
  status: string;
  answer: string | null;
  answeredAt: string | null;
  /** The answer is new to them. */
  unseen: boolean;
}

export function myTicket(row: TicketRow): MyTicket {
  return {
    id: row.id,
    number: ticketNumber(row.id),
    createdAt: row.createdAt.toISOString(),
    kind: isKind(row.kind) ? row.kind : null,
    message: row.message,
    // An answered message is answered, whatever the admins call its state.
    status: row.answer ? "Answered" : isStatus(row.status) ? STATUS_FOR_PERSON[row.status] : STATUS_FOR_PERSON.new,
    answer: row.answer,
    answeredAt: row.answeredAt?.toISOString() ?? null,
    unseen: row.answer !== null && row.answerSeenAt === null,
  };
}

export function createSupportHandlers(deps: SupportDeps) {
  const now = () => deps.now?.() ?? new Date();
  return {
    async POST(req: Request): Promise<Response> {
      const userId = await deps.userId();
      if (!userId) return json({ error: "Sign in to use the API." }, 401);
      let body: unknown;
      try {
        const text = await req.text();
        if (text.length > MAX_BODY_CHARS) return json({ error: "That is too much to send in one message. Shorten it and try again.", field: "message" }, 400);
        body = JSON.parse(text);
      } catch {
        return json({ error: "Body must be JSON." }, 400);
      }
      const read = readMessage(body);
      if (!read.ok) return json({ error: read.error, field: read.field }, 400);
      const at = now();
      const sent = body as { details?: unknown; context?: unknown };
      try {
        const recent = await deps.store.recentOf(userId, new Date(at.getTime() - DAY_MS));
        const last = recent[recent.length - 1];
        // Send pressed twice, or the request sent again: the ticket already made, not a second one.
        if (sameAsLast(last, read.kind, read.message, at)) {
          const kept = (await deps.store.listOf(userId, 5)).find((t) => t.id === last.id);
          if (kept) return json({ ticket: myTicket(kept), same: true });
        }
        const limit = limitProblem(recent.map((r) => r.createdAt), at);
        if (limit) return json({ error: limit }, 429);
        const client = sent.details === false ? EMPTY_CLIENT : readClientContext(sent.context, at);
        const context = ticketContext(client, await deps.account(userId, req));
        const row = await deps.store.create({ userId, kind: read.kind, message: read.message, context: JSON.stringify(context), urgency: urgencyByRules(read.kind, urgencySigns(context, at)) }, at);
        try {
          deps.afterKept?.(row);
        } catch (err) {
          // The ticket is kept; the reading can be asked for again on the admin page.
          console.error("[support] the reading could not be started", err instanceof Error ? err.name : err);
        }
        return json({ ticket: myTicket(row) }, 201);
      } catch (err) {
        console.error("[support] a message could not be kept", err instanceof Error ? err.name : err);
        return json({ error: "Your message could not be sent on our side. Nothing was lost on yours: try again in a minute, or email us." }, 500);
      }
    },

    async SEEN(): Promise<Response> {
      const userId = await deps.userId();
      if (!userId) return json({ error: "Sign in to use the API." }, 401);
      try {
        return json({ seen: await deps.store.markAnswersSeen(userId, now()) });
      } catch (err) {
        console.error("[support] answers could not be marked as seen", err instanceof Error ? err.name : err);
        return json({ error: "That could not be saved on our side." }, 500);
      }
    },
  };
}
