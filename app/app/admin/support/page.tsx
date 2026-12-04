import Link from "next/link";
import { notFound } from "next/navigation";
import { clerkClient } from "@clerk/nextjs/server";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { TicketDesk } from "@/components/admin/ticket-desk";
import { Icon } from "@/components/ui/icon";
import { adminUser } from "@/lib/admin/me";
import { before, parseContext, planWords, runWords, troubleWords } from "@/lib/support/context";
import { greetByName, parseReading, readingIsSetUp } from "@/lib/support/reading";
import { supportStore, type TicketRow } from "@/lib/support/server";
import type { Which } from "@/lib/support/store";
import { KIND_INFO, STATUS_LABEL, URGENCY_LABEL, byNeed, isKind, isStatus, isUrgency, needsYou, ticketNumber, type Status, type Urgency } from "@/lib/support/ticket";
import { answerTicket, noteTicket, readTicketNow, setTicketStatus } from "./actions";

export const metadata = { title: "Admin · Messages" };
export const dynamic = "force-dynamic";

/** The most tickets one view shows; past it the page says so. */
const LIST_MAX = 100;

const SHOWS: { key: Which; label: string }[] = [
  { key: "needs", label: "Need an answer" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles", timeZoneName: "short" });

const URGENCY_LOOK: Record<Urgency, string> = { high: "bg-bad-soft text-bad", normal: "bg-[#eceee9] text-ink-700", low: "bg-desk text-ink-500" };
const STATUS_LOOK: Record<Status, string> = { new: "bg-orange text-ink-950", open: "bg-[#e7efdf] text-[#294533]", done: "bg-[#eceee9] text-ink-700" };

interface Person {
  name: string | null;
  firstName: string | null;
  email: string | null;
}

/** Who wrote: the name and address as the sign-in service has them now. No address is kept with a ticket. */
async function peopleOf(ids: string[]): Promise<Map<string, Person> | null> {
  if (!ids.length) return new Map();
  try {
    const client = await clerkClient();
    const out = new Map<string, Person>();
    // The service answers for at most 100 accounts a call.
    for (let i = 0; i < ids.length; i += 100) {
      const res = await client.users.getUserList({ userId: ids.slice(i, i + 100), limit: 100 });
      for (const u of res.data) out.set(u.id, { name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || null, firstName: u.firstName ?? null, email: u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null });
    }
    return out;
  } catch (err) {
    console.error("[admin] could not read who wrote the messages", err instanceof Error ? err.name : err);
    return null;
  }
}

/**
 * Admin → Messages (2026-12-03, the owner: "make sure it will be reflected in admin panel. Make it smart."): every
 * message people sent from Contact us, as tickets. What needs an answer comes first, the urgent ones on top. Each
 * shows who wrote and on what plan, the AI's summary and likely cause where it has read the message, the message
 * itself, what the app attached to it, and the answer box (components/admin/ticket-desk.tsx).
 */
export default async function SupportAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await adminUser())) notFound();
  const params = await searchParams;
  const asked = Array.isArray(params.show) ? params.show[0] : params.show;
  const show: Which = asked === "done" || asked === "all" ? asked : "needs";
  // A ticket just answered and closed from this page (components/admin/ticket-desk.tsx): said at the top, since in
  // "Need an answer" its card has gone.
  const closedAsked = Number(Array.isArray(params.closed) ? params.closed[0] : params.closed);
  const closedId = Number.isInteger(closedAsked) && closedAsked > 0 ? closedAsked : null;

  let rows: TicketRow[] | null = null;
  let waiting: number | null = null;
  try {
    [rows, waiting] = await Promise.all([supportStore.list(show, LIST_MAX), supportStore.waiting()]);
  } catch (err) {
    console.error("[admin] the messages could not be read", err instanceof Error ? err.name : err);
  }
  const list = rows ? byNeed(rows) : [];
  const justClosed = closedId ? await supportStore.get(closedId).then((r) => (r?.status === "done" && r.answer ? r : null)).catch(() => null) : null;
  // Who wrote: the people of the tickets listed, and of the one just closed (which may no longer be in the list).
  const ids = [...new Set([...list.map((r) => r.userId), ...(justClosed ? [justClosed.userId] : [])])];
  const [people, sentBy] = await Promise.all([peopleOf(ids), supportStore.countsOf(ids).catch(() => new Map<string, number>())]);
  const urgent = list.filter((r) => needsYou(r.status) && r.urgency === "high").length;
  const canRead = readingIsSetUp();

  return (
    <div className="flex min-w-0 flex-col gap-7" data-admin-support>
      <AdminSwitch on="support" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Messages</p>
        <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.055em] text-ink-950 sm:text-[52px]">
          What people wrote.
          <br />
          <span className="text-[#7d878c]">What needs you.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-500">
          Every message sent from Contact us is a ticket here. What needs an answer comes first, the urgent ones on top. Saving an answer shows it to the person in the app; your own mail app sends it by email.
          {canRead ? " The AI reads each message for you: its summary and its draft are a start, never the answer." : " The AI reading is not set up on this site, so messages are sorted by the rules alone."}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Which messages" className="flex w-fit max-w-full flex-wrap rounded-[10px] bg-[#e9ebe5] p-1 text-sm" data-support-shows>
          {SHOWS.map((s) => (
            <Link key={s.key} href={s.key === "needs" ? "/app/admin/support" : `/app/admin/support?show=${s.key}`} aria-current={s.key === show ? "page" : undefined} className={`rounded-[7px] px-3.5 py-2 ${s.key === show ? "bg-white font-bold text-ink-950 shadow-sm" : "font-medium text-ink-700 hover:text-ink-950"}`} data-support-show={s.key}>
              {s.label}
              {s.key === "needs" && !!waiting && <span className="tabular ml-1.5 text-ink-500">{waiting}</span>}
            </Link>
          ))}
        </nav>
        {waiting !== null && (
          <p className="text-sm text-ink-700" data-support-waiting>
            <strong className="tabular font-bold text-ink-950">{waiting}</strong> {waiting === 1 ? "message waits" : "messages wait"} for an answer
            {show === "needs" && urgent > 0 && (
              <>
                , <strong className="font-bold text-bad">{urgent} urgent</strong>
              </>
            )}
            .
          </p>
        )}
      </div>

      {justClosed && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-good-line bg-good-soft px-4 py-3 text-sm font-semibold text-good" data-support-closed={justClosed.id}>
          <Icon name="check" className="h-4 w-4" strokeWidth={2.2} />
          <span>
            Ticket {ticketNumber(justClosed.id)} is answered and Done. The person sees your answer on their Contact us page.
            {people?.get(justClosed.userId)?.email ? " If your mail app did not open, the ticket is under Done, with “Open in my email”." : ""}
          </span>
          {show !== "done" && (
            <Link href="/app/admin/support?show=done" className="underline underline-offset-2">
              See Done
            </Link>
          )}
        </p>
      )}

      {rows === null ? (
        <p className="rounded-lg border border-bad-line bg-bad-soft px-4 py-3 text-sm font-semibold text-bad" data-support-unread>
          The messages could not be read just now. Nothing is lost: open this page again in a minute.
        </p>
      ) : list.length === 0 ? (
        <div className="card flex items-center gap-3.5 p-6" data-support-empty>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-good-soft text-good">
            <Icon name="check" className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <p className="text-sm leading-relaxed text-ink-700">{show === "needs" ? "Nothing waits for an answer. A new message shows here, and as an orange number on Admin in the sidebar." : show === "done" ? "No ticket is Done yet." : "Nobody has written yet."}</p>
        </div>
      ) : (
        <>
          {people === null && (
            <p className="rounded-lg border border-thin-line bg-thin-soft px-4 py-3 text-sm text-ink-900" data-support-no-people>
              The sign-in service did not answer, so names and email addresses are missing below. Open this page again in a minute to see them.
            </p>
          )}
          <ul className="flex flex-col gap-5">
            {list.map((row) => {
              const context = parseContext(row.context);
              const reading = parseReading(row.reading);
              const who = people?.get(row.userId) ?? null;
              const status: Status = isStatus(row.status) ? row.status : "new";
              const urgency: Urgency = isUrgency(row.urgency) ? row.urgency : "normal";
              const kind = isKind(row.kind) ? row.kind : null;
              const others = (sentBy.get(row.userId) ?? 1) - 1;
              const on = [context.device, context.browser, context.screen].filter(Boolean).join(" · ");
              return (
                <li key={row.id} className="card flex flex-col gap-5 p-5 sm:p-6" data-ticket={row.id} data-ticket-status={status} data-ticket-urgency={urgency}>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
                    <span className="tabular text-lg font-bold tracking-[-0.02em] text-ink-950">{ticketNumber(row.id)}</span>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_LOOK[status]}`}>{STATUS_LABEL[status]}</span>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${URGENCY_LOOK[urgency]}`} data-ticket-urgency-chip>
                      {URGENCY_LABEL[urgency]}
                    </span>
                    {kind && <span className="rounded-full border border-ink-200 px-2.5 py-1 text-[11px] font-semibold text-ink-700">{KIND_INFO[kind].label}</span>}
                    <span className="ml-auto text-xs text-ink-500">{when(row.createdAt)}</span>
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm" data-ticket-who>
                    <span className="font-bold text-ink-950">{who?.name ?? (who ? "No name" : "Account")}</span>
                    {who?.email ? (
                      <a href={`mailto:${who.email}`} className="break-all font-semibold text-[#b9411d] underline underline-offset-2" data-ticket-email>
                        {who.email}
                      </a>
                    ) : (
                      <span className="break-all text-xs text-ink-500">{row.userId}</span>
                    )}
                    <span className="text-ink-500">
                      {planWords(context.plan)}
                      {context.credits ? ` · ${context.credits} single ${context.credits === 1 ? "analysis" : "analyses"} left` : ""}
                    </span>
                    {others > 0 && (
                      <span className="text-ink-500" data-ticket-others>
                        {others} other {others === 1 ? "message" : "messages"} from this person
                      </span>
                    )}
                  </div>

                  {reading && (
                    <div className="rounded-xl border border-[#f3d2c4] bg-[#fff7f3] p-4" data-ticket-reading>
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#b9411d]">
                        <Icon name="sparkle" className="h-3.5 w-3.5" />
                        AI summary
                      </p>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink-900">{reading.summary}</p>
                      {reading.cause && (
                        <p className="mt-2 text-sm leading-relaxed text-ink-700">
                          <strong className="font-bold text-ink-900">Likely cause:</strong> {reading.cause}
                        </p>
                      )}
                      {(kind !== reading.kind || reading.language) && (
                        <p className="mt-2 text-xs text-ink-500">
                          {kind !== reading.kind && <>Reads as: {KIND_INFO[reading.kind].label}. </>}
                          {reading.language && <>Written in {reading.language}; the draft answers in it.</>}
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">Their message</p>
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink-950" data-ticket-message>
                      {row.message}
                    </p>
                  </div>

                  <details className="group rounded-xl border border-ink-200 bg-desk px-4 py-3" data-ticket-context>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-semibold text-ink-700 [&::-webkit-details-marker]:hidden">
                      <span>
                        What came with it
                        {context.trouble.length + context.runs.length > 0 && (
                          <span className="ml-2 rounded-full bg-[#fff1ea] px-2 py-0.5 text-[11px] font-bold text-[#b9411d]">
                            {context.trouble.length + context.runs.length} {context.trouble.length + context.runs.length === 1 ? "thing" : "things"} went wrong
                          </span>
                        )}
                      </span>
                      <Icon name="chevron-down" className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" />
                    </summary>
                    <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[auto_1fr]">
                      <dt className="font-semibold text-ink-500">Page before writing</dt>
                      <dd className="break-all text-ink-900">{context.page ?? "Not sent"}</dd>
                      <dt className="font-semibold text-ink-500">On</dt>
                      <dd className="text-ink-900">{on || "Not known"}</dd>
                      <dt className="font-semibold text-ink-500">What the app saw</dt>
                      <dd className="text-ink-900">
                        {context.trouble.length === 0 ? (
                          "Nothing went wrong that the app noticed (or the person left it off)."
                        ) : (
                          <ul className="flex flex-col gap-1">
                            {context.trouble.map((t, i) => (
                              <li key={`${t.at}-${i}`}>
                                {troubleWords(t)} <span className="text-ink-500">({before(t.at, row.createdAt)})</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </dd>
                      <dt className="font-semibold text-ink-500">Runs that did not finish</dt>
                      <dd className="text-ink-900">
                        {context.runs.length === 0 ? (
                          "None in the two days before."
                        ) : (
                          <ul className="flex flex-col gap-1">
                            {context.runs.map((r, i) => (
                              <li key={`${r.at}-${i}`}>
                                {runWords(r)} <span className="text-ink-500">({before(new Date(r.at).getTime(), row.createdAt)})</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </dd>
                    </dl>
                  </details>

                  {row.answer && row.answeredAt && (
                    <p className="text-xs text-ink-500" data-ticket-answered>
                      Answered {when(row.answeredAt)}
                      {row.answeredName ? ` by ${row.answeredName}` : ""}. {row.answerSeenAt ? `The person saw it ${when(row.answerSeenAt)}.` : "The person has not opened it in the app yet."}
                    </p>
                  )}

                  <TicketDesk
                    id={row.id}
                    status={status}
                    message={row.message}
                    answer={row.answer}
                    draft={reading ? greetByName(reading.draft, who?.firstName) : null}
                    note={row.note}
                    to={who?.email ?? null}
                    canRead={canRead}
                    show={show}
                    hasReading={reading !== null}
                    setStatus={setTicketStatus}
                    saveAnswer={answerTicket}
                    saveNote={noteTicket}
                    readNow={readTicketNow}
                  />
                </li>
              );
            })}
          </ul>
          {rows.length === LIST_MAX && <p className="text-xs text-ink-500">The newest {LIST_MAX} are shown.</p>}
        </>
      )}
    </div>
  );
}
