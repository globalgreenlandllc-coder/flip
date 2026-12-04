"use client";

/**
 * What an admin does with one ticket on Admin → Messages (2026-12-03): write the answer (it starts as the AI's draft
 * where there is one, said to be a draft), save it so the person sees it on Contact us, open it in the admin's own
 * mail app to send it too (RenoFlip sends no email itself), move the ticket between New, In progress and Done, and
 * keep a note of their own. The actions are the page's (app/app/admin/support/actions.ts); each checks who is asking.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { ANSWER_MAX, NOTE_MAX, STATUS_LABEL, answerMailto, type Status } from "@/lib/support/ticket";

type Done = { ok: true } | { ok: false; error: string };

export interface TicketDeskProps {
  id: number;
  status: Status;
  /** What the person wrote, for the email's quote. */
  message: string;
  /** The answer saved, if any. */
  answer: string | null;
  /** The AI's draft, already greeting the person by name where it is known. */
  draft: string | null;
  note: string | null;
  /** The person's address, or null when the sign-in service could not say. */
  to: string | null;
  /** The AI reading is set up on this site. */
  canRead: boolean;
  /** Which list the page is showing: where a ticket just closed is said, once it has left "Need an answer". */
  show: "needs" | "done" | "all";
  hasReading: boolean;
  setStatus: (id: number, status: Status) => Promise<Done>;
  saveAnswer: (id: number, answer: string, close: boolean) => Promise<Done>;
  saveNote: (id: number, note: string) => Promise<Done>;
  readNow: (id: number) => Promise<Done>;
}

export function TicketDesk(p: TicketDeskProps) {
  const [text, setText] = useState(p.answer ?? p.draft ?? "");
  // The box holds the AI's words until the admin changes them, or once an answer is saved.
  const [isDraft, setIsDraft] = useState(p.answer === null && !!p.draft);
  const [saved, setSaved] = useState(p.answer);
  // A new reading brings a new draft ("Read with AI"). It takes the box only while the box still holds the AI's words
  // or nothing: never over what the admin has written, or over an answer already saved.
  const [draftSeen, setDraftSeen] = useState(p.draft);
  if (p.draft !== draftSeen) {
    setDraftSeen(p.draft);
    if (saved === null && p.draft && (isDraft || !text.trim())) {
      setText(p.draft);
      setIsDraft(true);
    }
  }
  const [note, setNote] = useState(p.note ?? "");
  const [noteOpen, setNoteOpen] = useState(!!p.note);
  const [said, setSaid] = useState<{ ok: boolean; words: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const [doing, setDoing] = useState<string | null>(null);

  const run = (what: string, action: () => Promise<Done>, done: string, after?: () => void) => {
    setDoing(what);
    setSaid(null);
    start(async () => {
      let res: Done;
      try {
        res = await action();
      } catch {
        res = { ok: false, error: "That did not reach the server. Check your connection and try again." };
      }
      if (res.ok) after?.();
      setSaid(res.ok ? { ok: true, words: done } : { ok: false, words: res.error });
      setDoing(null);
    });
  };

  const trimmed = text.trim();
  const changed = trimmed !== (saved ?? "").trim();
  // The link is made from what people wrote: if it ever cannot be made, there is no email button, and the rest works.
  let mail: string | null = null;
  try {
    mail = p.to && trimmed ? answerMailto({ to: p.to, id: p.id, answer: trimmed, message: p.message }) : null;
  } catch {
    mail = null;
  }
  /** Keep the answer and mark the ticket Done. The page then says so at its top: in "Need an answer" this card goes. */
  const close = (done: string) =>
    run("answer-close", () => p.saveAnswer(p.id, trimmed, true), done, () => {
      setSaved(trimmed);
      setIsDraft(false);
      router.replace(`/app/admin/support?${p.show === "needs" ? "" : `show=${p.show}&`}closed=${p.id}`, { scroll: false });
    });
  const next: Status[] = p.status === "done" ? ["open"] : p.status === "open" ? ["done", "new"] : ["open", "done"];
  const statusWords: Record<Status, string> = { new: "Back to New", open: p.status === "done" ? "Reopen" : "Mark In progress", done: "Mark Done" };

  return (
    <div className="flex flex-col gap-4" data-ticket-desk={p.id}>
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={`answer-${p.id}`} className="text-[13px] font-bold text-ink-900">
            Your answer
          </label>
          {isDraft && (
            <span className="rounded-full bg-[#fff1ea] px-2.5 py-0.5 text-[11px] font-bold text-[#b9411d]" data-ticket-draft>
              AI draft: read it and change it before you send
            </span>
          )}
        </div>
        <textarea
          id={`answer-${p.id}`}
          rows={7}
          className="input input-write min-h-[150px] resize-y"
          value={text}
          maxLength={ANSWER_MAX}
          onChange={(e) => {
            setText(e.target.value);
            setIsDraft(false);
          }}
          data-ticket-answer
        />
        <p className="mt-1.5 text-xs text-ink-500">Saving shows the answer to the person on their Contact us page. RenoFlip sends no email by itself: your own mail app opens with the answer written, and you press Send there.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {/* One press for the usual way: the admin's own mail app opens with the answer written (it is a link, so the
            press itself opens it), the answer is kept (the person sees it on Contact us) and the ticket is Done. If
            the keeping fails it is said here and nothing changed; the ticket then moves to Done, where "Open in my
            email" opens the answer again. Without the person's address it is a plain button that keeps and closes. */}
        {mail ? (
          <a
            href={mail}
            className={`btn-primary rf-wrap ${pending ? "pointer-events-none opacity-55" : ""}`}
            aria-disabled={pending || undefined}
            onClick={(e) => {
              if (pending) e.preventDefault();
              else close("Answer saved and the ticket is Done. Your mail app opens with it: press Send there.");
            }}
            data-ticket-save-close
          >
            <Icon name="mail" className="h-4 w-4" />
            {doing === "answer-close" ? "Saving…" : "Save, mark Done and open in my email"}
          </a>
        ) : (
          <button type="button" className="btn-primary rf-wrap" disabled={pending || !trimmed} aria-busy={doing === "answer-close"} onClick={() => close("Answer saved. The ticket is Done.")} data-ticket-save-close>
            {doing === "answer-close" ? "Saving…" : p.to ? "Save, mark Done and open in my email" : "Save answer and mark Done"}
          </button>
        )}
        <button type="button" className="btn-secondary rf-wrap" disabled={pending || !trimmed || !changed} aria-busy={doing === "answer"} onClick={() => run("answer", () => p.saveAnswer(p.id, trimmed, false), "Answer saved. The ticket is In progress.", () => { setSaved(trimmed); setIsDraft(false); })} data-ticket-save>
          {doing === "answer" ? "Saving…" : "Save answer, keep it open"}
        </button>
        {mail && saved !== null && !changed && (
          <a href={mail} className="text-sm font-semibold text-[#b9411d] underline underline-offset-2" data-ticket-mail>
            Open in my email
          </a>
        )}
        {!p.to && <span className="text-xs text-ink-500">The person&apos;s email could not be read just now, so the answer cannot be opened in your mail.</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 border-t border-ink-100 pt-4">
        <span className="text-xs font-semibold text-ink-500">This ticket is {STATUS_LABEL[p.status]}.</span>
        {next.map((s) => (
          <button key={s} type="button" className="rounded-[7px] border border-ink-200 bg-white px-3 py-1.5 text-xs font-bold text-ink-900 hover:bg-[#eceee9] disabled:opacity-55" disabled={pending} onClick={() => run(`status-${s}`, () => p.setStatus(p.id, s), `Now ${STATUS_LABEL[s]}.`)} data-ticket-status-to={s}>
            {doing === `status-${s}` ? "Saving…" : statusWords[s]}
          </button>
        ))}
        {p.canRead && (
          <button type="button" className="rounded-[7px] border border-ink-200 bg-white px-3 py-1.5 text-xs font-bold text-ink-900 hover:bg-[#eceee9] disabled:opacity-55" disabled={pending} onClick={() => run("read", () => p.readNow(p.id), "Read. The summary and the draft are above.")} data-ticket-read>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="sparkle" className="h-3.5 w-3.5" />
              {doing === "read" ? "Reading…" : p.hasReading ? "Read again with AI" : "Read with AI"}
            </span>
          </button>
        )}
        <button type="button" className="ml-auto text-xs font-semibold text-ink-700 underline underline-offset-2 hover:text-ink-950" onClick={() => setNoteOpen((v) => !v)} aria-expanded={noteOpen} data-ticket-note-toggle>
          {noteOpen ? "Hide the note" : p.note ? "Your note" : "Add a note of your own"}
        </button>
      </div>

      {noteOpen && (
        <div data-ticket-note>
          <label htmlFor={`note-${p.id}`} className="mb-1.5 block text-[13px] font-bold text-ink-900">
            Your own note <span className="font-normal text-ink-500">(the person never sees it)</span>
          </label>
          <textarea id={`note-${p.id}`} rows={3} className="input input-write resize-y" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} data-ticket-note-text />
          <button type="button" className="btn-secondary mt-2" disabled={pending || note.trim() === (p.note ?? "").trim()} onClick={() => run("note", () => p.saveNote(p.id, note), "Note saved.")} data-ticket-note-save>
            {doing === "note" ? "Saving…" : "Save note"}
          </button>
        </div>
      )}

      {said && (
        <p role="status" className={`rounded-lg px-3.5 py-2.5 text-sm font-semibold ${said.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`} data-ticket-said={said.ok ? "ok" : "error"}>
          {said.words}
        </p>
      )}
    </div>
  );
}
