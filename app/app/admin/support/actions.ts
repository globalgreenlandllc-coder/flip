"use server";

import { revalidatePath } from "next/cache";
import { adminUser } from "@/lib/admin/me";
import { readAndKeep, supportStore } from "@/lib/support/server";
import { ANSWER_MAX, NOTE_MAX, isStatus, tidyText } from "@/lib/support/ticket";

/**
 * What an admin does with a ticket on Admin → Messages (2026-12-03). The page checks who is asking before it shows
 * anything; every action here checks again before it does anything (a server action can be called by anyone who
 * knows its address), and answers "Not found." to anyone else, as the page does.
 */
export type Done = { ok: true } | { ok: false; error: string };

const NOT_FOUND: Done = { ok: false, error: "Not found." };
const NOT_SAVED: Done = { ok: false, error: "That could not be saved just now. Nothing changed; try again in a minute." };
const idOf = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

/** The count on Admin (the frame) and the list both change: every page under the workspace is drawn again. */
const redraw = () => revalidatePath("/app", "layout");

async function change(what: string, run: () => Promise<unknown>): Promise<Done> {
  try {
    if (!(await run())) return { ok: false, error: "That message is no longer there." };
    redraw();
    return { ok: true };
  } catch (err) {
    console.error(`[support] ${what} could not be saved`, err instanceof Error ? err.name : err);
    return NOT_SAVED;
  }
}

/** New, In progress or Done. */
export async function setTicketStatus(id: unknown, status: unknown): Promise<Done> {
  if (!(await adminUser())) return NOT_FOUND;
  const n = idOf(id);
  if (n === null || !isStatus(status)) return { ok: false, error: "That could not be read." };
  return change("a ticket's state", () => supportStore.setStatus(n, status));
}

/**
 * Keep the answer: the person sees it under their message on Contact us (marked new until they have). `close` also
 * marks the ticket Done; without it the ticket is In progress. RenoFlip sends no email itself: the admin page then
 * offers the answer in the admin's own mail app.
 */
export async function answerTicket(id: unknown, answer: unknown, close: unknown): Promise<Done> {
  const admin = await adminUser();
  if (!admin) return NOT_FOUND;
  const n = idOf(id);
  if (n === null || typeof answer !== "string") return { ok: false, error: "That could not be read." };
  const text = tidyText(answer);
  if (!text) return { ok: false, error: "Write the answer first." };
  if (text.length > ANSWER_MAX) return { ok: false, error: `That answer is too long (${text.length.toLocaleString("en-US")} characters; the most is ${ANSWER_MAX.toLocaleString("en-US")}).` };
  return change("an answer", () => supportStore.saveAnswer(n, { answer: text, by: admin.id, name: admin.name, at: new Date(), status: close === true ? "done" : "open" }));
}

/** The admins' own note on a ticket. Never shown to the person. An empty one removes it. */
export async function noteTicket(id: unknown, note: unknown): Promise<Done> {
  if (!(await adminUser())) return NOT_FOUND;
  const n = idOf(id);
  if (n === null || typeof note !== "string") return { ok: false, error: "That could not be read." };
  const text = tidyText(note);
  if (text.length > NOTE_MAX) return { ok: false, error: `That note is too long (the most is ${NOTE_MAX.toLocaleString("en-US")} characters).` };
  return change("a note", () => supportStore.saveNote(n, text || null));
}

/** Ask the AI to read a ticket now: one it has not read (the reading failed, or was not set up then), or again. */
export async function readTicketNow(id: unknown): Promise<Done> {
  if (!(await adminUser())) return NOT_FOUND;
  const n = idOf(id);
  if (n === null) return { ok: false, error: "That could not be read." };
  const outcome = await readAndKeep(n);
  if (outcome === "read") {
    redraw();
    return { ok: true };
  }
  return { ok: false, error: outcome === "off" ? "The AI reading is not set up on this site." : outcome === "gone" ? "That message is no longer there." : "The AI did not read it just now. Try again in a minute." };
}
