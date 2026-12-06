import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { Icon } from "@/components/ui/icon";
import { shortDay } from "@/components/ui/format";
import { adminUser } from "@/lib/admin/me";
import { WHAT_LABEL, didWords, dollars, failuresByWhy, lineUp, monthlyNow, moneyOf, payoutWords, runKindWords, runResult, runsWords, split, stateOf, summaryWords, totalsOf, userCounts, userRows, whereWords, type Account, type Did, type Line, type Run } from "@/lib/admin/money";
import { ACCOUNTS_READ, CUSTOMERS_MAX, PAYMENTS_MAX, RUNS_SHOWN, readAccounts, readBalance, readCustomers, readDid, readLastSeen, readPayments, readPayouts, readPlansNow, readRecords, readRuns } from "@/lib/admin/money-read";
import { peopleOf } from "@/lib/admin/people";
import { adminIdSet, lastKnownAdminIdSet } from "@/lib/admin/who";
import { stripeConfig } from "@/lib/billing/stripe";

export const metadata = { title: "Admin · Users & money" };
export const dynamic = "force-dynamic";
/** Stripe is asked once for each of RenoFlip's customers (a few at a time): the page may take longer than most. */
export const maxDuration = 60;

/** The most payments the list at the foot shows. */
const LIST_MAX = 200;

/** A day Stripe gives as a date (a payout's arrival, the day money clears): midnight UTC, so said on UTC's calendar. */
const stripeDay = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
const n = (v: number) => v.toLocaleString("en-US");

/** A read that may fail: the page says which part could not be read instead of falling over. */
async function read<T>(what: string, get: () => Promise<T>): Promise<T | null> {
  try {
    return await get();
  } catch (err) {
    console.error(`[admin] could not read ${what}`, err instanceof Error ? err.name : err);
    return null;
  }
}

function Tile({ label, value, note, strong = false, mark }: { label: string; value: string; note?: string; strong?: boolean; mark: string }) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 rounded-[14px] border p-5 ${strong ? "border-ink-950 bg-ink-950 text-white" : "border-ink-200 bg-white"}`} data-money-tile={mark}>
      <p className={`text-[11px] font-bold uppercase tracking-[0.08em] ${strong ? "text-[#b9c4c0]" : "text-ink-500"}`}>{label}</p>
      <p className={`tabular text-[28px] font-bold leading-none tracking-[-0.04em] ${strong ? "text-white" : "text-ink-950"}`} data-money-value>
        {value}
      </p>
      {note && <p className={`text-xs leading-snug ${strong ? "text-[#b9c4c0]" : "text-ink-500"}`}>{note}</p>}
    </div>
  );
}

const LOOK = { good: "bg-good-soft text-good", back: "bg-[#eceee9] text-ink-700", bad: "bg-bad-soft text-bad", wait: "bg-thin-soft text-ink-900" } as const;
const TH = "px-3 py-3 font-medium";
const TD = "px-3 py-3 align-top";
const NONE = <span className="text-ink-300">None</span>;
/** What could not be read is said as that: never drawn as a zero or a "None". */
const UNREAD = <span className="text-xs font-semibold text-bad">Not read</span>;

/**
 * "2 worked · 1 failed", the failed in red; "None" for someone who never tried. `asked`: times a full analysis stopped
 * at a question to the person (a link its site refused); said, in amber, only for someone who got no result.
 */
function Runs({ worked, failed, asked = 0, mark }: { worked: number; failed: number; asked?: number; mark: string }) {
  const words = runsWords(worked, failed, asked);
  if (!words) return NONE;
  const parts = [
    words.worked && <span key="worked" className="font-semibold text-good">{words.worked}</span>,
    words.failed && <span key="failed" className="font-semibold text-bad">{words.failed}</span>,
    words.asked && <span key="asked" className="font-semibold text-amber-700" data-user-runs-asked>{words.asked}</span>,
  ].filter(Boolean);
  return (
    <span data-user-runs={mark}>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <span className="text-ink-300"> · </span>}
          {part}
        </span>
      ))}
    </span>
  );
}

/**
 * Admin → Users & money (2026-12-04, the owner: "add financial statistics: if people paid for something, that the money
 * came already … how many users, what they did, and how much they pay. Show what kind of analysis they did, and
 * whether it went through. But it should be really short and understandable"). One page: a sentence that says it all,
 * six numbers, every user with what they did and what they paid, their analyses one by one with how each ended, and
 * where the money is. The money is read from Stripe as the page opens (lib/admin/money-read.ts); who did what, from
 * RenoFlip's own records. The admins' own accounts are counted nowhere. Nothing is changed anywhere.
 */
export default async function MoneyAdminPage() {
  const admin = await adminUser();
  if (!admin) notFound();
  const now = new Date();
  const stripe = stripeConfig();

  const [accounts, charges, balance, payouts, adminIds, plansNow] = await Promise.all([
    read("the accounts", () => readAccounts()),
    // RenoFlip's own customers first (its records), then each one's payments (Stripe).
    stripe
      ? read("the payments from Stripe", async () => {
          const ours = await readCustomers(stripe.mode);
          return { ...(await readPayments(stripe, [...ours.customers.keys()])), customers: ours.customers, moreCustomers: ours.more };
        })
      : null,
    stripe ? read("the Stripe balance", () => readBalance(stripe)) : null,
    stripe ? read("the payouts from Stripe", () => readPayouts(stripe)) : null,
    adminIdSet(),
    stripe ? read("the monthly plans", () => readPlansNow(stripe.mode, now)) : [],
  ]);
  // The admins' own: this admin, the admins the sign-in service names (or, when it cannot be asked just now, the last
  // list it gave), and the accounts read that are admins'. When neither the list nor the accounts could be read, the
  // page says that another admin's own may be among the numbers.
  const knownAdmins = adminIds ?? (await lastKnownAdminIdSet());
  const adminsKnown = knownAdmins !== null || accounts !== null;
  const own = new Set<string>([admin.id, ...(knownAdmins ?? []), ...(accounts?.list.filter((a) => a.admin).map((a) => a.id) ?? [])]);
  const records = stripe && charges ? await read("what the payments bought", () => readRecords(stripe.mode, charges.customers, charges.payments, own)) : null;
  const lined = charges && records ? lineUp(charges.payments, records) : null;
  const lines: Line[] | null = lined ? lined.lines : null;
  const { customers, own: ownLines } = split(lines ?? []);
  const totals = lines ? totalsOf(customers) : null;
  const monthly = plansNow ? monthlyNow(plansNow, own) : null;

  // Every account that is not an admin's, and anyone who paid and is not among them (a closed account, or an older one).
  const listed: Account[] = accounts?.list.filter((a) => !a.admin) ?? [];
  const known = new Set(listed.map((a) => a.id));
  const payersApart = [...new Set(customers.map((l) => l.userId))].filter((id) => !known.has(id));
  const apart = payersApart.length ? await peopleOf(payersApart) : new Map();
  const everyone: Account[] = [...listed, ...payersApart.map((id) => ({ id, name: apart?.get(id)?.name ?? null, email: apart?.get(id)?.email ?? null, createdAt: null }))];
  const ids = everyone.map((a) => a.id);
  const [did, lastSeen, runs] = await Promise.all([read("what the accounts did", () => readDid(ids, now)), read("when the accounts were last seen", () => readLastSeen(ids)), read("the runs", () => readRuns(ids))]);
  const rows = userRows({ accounts: everyone, did: did ?? new Map<string, Did>(), lastSeen: lastSeen ?? new Map<string, Date>(), lines: lines ?? [], plans: plansNow ?? [], ownIds: own });
  const counts = userCounts(rows);
  const nameOf = new Map(everyone.map((a) => [a.id, a]));
  const who = (userId: string) => nameOf.get(userId) ?? null;
  const moreAccounts = accounts ? Math.max(0, accounts.total - accounts.list.length) : 0;

  return (
    <div className="flex min-w-0 flex-col gap-7" data-admin-money>
      <AdminSwitch on="money" />
      <div className="min-w-0">
        <p className="kicker text-ink-500">Owner · Users &amp; money</p>
        <h1 className="mt-5 text-[40px] font-bold leading-[1.02] tracking-[-0.055em] text-ink-950 sm:text-[52px]">
          Who signed up.
          <br />
          <span className="text-[#7d878c]">What they did and paid.</span>
        </h1>
        {accounts ? (
          <p className="mt-5 max-w-3xl text-[19px] font-semibold leading-snug tracking-[-0.02em] text-ink-950" data-users-summary>
            {summaryWords(counts, stripe ? totals : { paid: 0, kept: 0 }, { didRead: did !== null, newest: moreAccounts > 0 ? accounts.list.length : null })}
          </p>
        ) : (
          <p className="mt-5 max-w-3xl rounded-lg border border-thin-line bg-thin-soft px-4 py-3 text-sm text-ink-900" data-users-unread>
            The sign-in service did not answer just now, so the accounts could not be listed. Open this page again in a minute.
          </p>
        )}
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-500">Every account, what it did in RenoFlip, and what it paid. Your own accounts (the admins&apos;) are not counted. Times are Pacific.</p>
      </div>

      {stripe?.mode === "test" && (
        <p className="rounded-lg border border-thin-line bg-thin-soft px-4 py-3 text-sm font-semibold text-ink-900" data-money-test>
          A TEST key is connected: the money on this page is test money. No real money has moved.
        </p>
      )}
      {!stripe && (
        <p className="rounded-lg border border-thin-line bg-thin-soft px-4 py-3 text-sm text-ink-900" data-money-no-stripe>
          No Stripe key is connected, so nothing can be paid and there is no money to show.{" "}
          <Link href="/app/admin/payments" className="font-semibold text-[#b9411d] underline underline-offset-2">
            Admin → Payments
          </Link>{" "}
          says how to connect it.
        </p>
      )}
      {stripe && lines === null && (
        <p className="rounded-lg border border-bad-line bg-bad-soft px-4 py-3 text-sm font-semibold text-bad" data-money-unread>
          Stripe did not answer just now, so the payments could not be read. Nothing is wrong with the money: open this page again in a minute.
        </p>
      )}

      {(moreAccounts > 0 || charges?.cut || charges?.moreCustomers || !!charges?.unread || !adminsKnown) && (
        <ul className="flex flex-col gap-1.5 rounded-lg border border-thin-line bg-thin-soft px-4 py-3 text-sm text-ink-900" data-money-short>
          {!!charges?.unread && (
            <li data-money-short-unread>
              The payments of {n(charges.unread)} {charges.unread === 1 ? "customer" : "customers"} could not be read from Stripe just now: the money below is short of {charges.unread === 1 ? "theirs" : "them"}. Open this page again in a minute.
            </li>
          )}
          {charges?.cut && <li data-money-cut>There are more payments than this page reads in one go ({n(PAYMENTS_MAX)}): the money below is short of some.</li>}
          {charges?.moreCustomers && <li data-money-more-customers>Only the newest {n(CUSTOMERS_MAX)} customers&apos; payments are read: the money below is short of older customers&apos;.</li>}
          {moreAccounts > 0 && (
            <li data-money-more-accounts>
              Only the newest {n(ACCOUNTS_READ)} accounts are on this page: {n(moreAccounts)} older ones are not, and are in none of the counts of users.
            </li>
          )}
          {!adminsKnown && <li data-money-admins-unknown>The sign-in service did not answer, so this page cannot tell which accounts are other admins&apos;: their own payments may be among the numbers below.</li>}
        </ul>
      )}

      <section aria-label="The numbers" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-money-tiles>
        <Tile mark="users" label="Users" value={accounts ? n(counts.users) : "Not read"} note={accounts ? (moreAccounts > 0 ? `Of the newest ${n(ACCOUNTS_READ)} accounts.` : "Everyone who signed up.") : undefined} />
        <Tile mark="used" label="Used RenoFlip" value={accounts && did ? n(counts.used) : "Not read"} note="Ran an analysis, saved a deal, searched a ZIP code or wrote to us." />
        <Tile mark="payers" label="Paid" value={totals ? n(counts.paid) : stripe ? "Not read" : "0"} note={totals && totals.payments > 0 ? `${n(totals.payments)} ${totals.payments === 1 ? "payment" : "payments"} in all. Someone refunded in full is not counted.` : "People whose payment stayed."} />
        <Tile mark="paid" label="Paid in" value={totals ? dollars(totals.paid) : stripe ? "Not read" : dollars(0)} note={totals && totals.refunded + totals.disputed > 0 ? `${dollars(totals.refunded + totals.disputed)} of it went back (refunds${totals.disputed > 0 ? ", disputes" : ""}).` : "Everything customers paid."} />
        <Tile mark="kept" strong label="Kept" value={totals ? dollars(totals.kept) : stripe ? "Not read" : dollars(0)} note={totals ? `After refunds and Stripe's fees (${dollars(totals.fees)}${totals.feesUnknown > 0 ? ", some not known yet" : ""}).` : undefined} />
        <Tile
          mark="monthly"
          label="Every month, as things stand"
          value={monthly ? dollars(monthly.cents) : "Not read"}
          note={
            monthly
              ? `${monthly.people === 0 ? "Nobody is on a monthly plan that goes on." : `${n(monthly.people)} ${monthly.people === 1 ? "person is" : "people are"} on a paid monthly plan that goes on.`}${monthly.stopping > 0 ? ` ${n(monthly.stopping)} more ${monthly.stopping === 1 ? "plan is" : "plans are"} set to stop at the month's end.` : ""}`
              : "The plans could not be read just now."
          }
        />
      </section>

      <section aria-labelledby="users-each" className="flex flex-col gap-3.5" data-users-each>
        <h2 id="users-each" className="text-[19px] font-bold tracking-[-0.03em] text-ink-950">
          Each user
        </h2>
        {rows.length === 0 ? (
          <p className="text-sm text-ink-500">{accounts ? "Nobody has signed up yet." : "The accounts could not be listed just now."}</p>
        ) : (
          <div className="overflow-x-auto rounded-[14px] border border-ink-200 bg-white">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-[#f6f7f3] text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
                <tr>
                  <th className={`${TH} pl-4`}>Person</th>
                  <th className={TH}>Signed up</th>
                  <th className={TH}>Full analyses</th>
                  <th className={TH}>Quick numbers</th>
                  <th className={TH}>Also</th>
                  <th className={TH}>Paid</th>
                  <th className={`${TH} pr-4`}>Last seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((r) => {
                  const also = didWords(r.did);
                  return (
                    <tr key={r.account.id} data-user={r.account.id}>
                      <td className={`${TD} max-w-[250px] pl-4`}>
                        <span className="block break-words font-semibold text-ink-950">{r.account.name ?? r.account.email ?? "Account"}</span>
                        {r.account.name && r.account.email && (
                          <a href={`mailto:${r.account.email}`} className="block break-all text-xs text-[#b9411d] underline underline-offset-2">
                            {r.account.email}
                          </a>
                        )}
                        {!r.account.name && !r.account.email && <span className="block break-all text-xs text-ink-500">{r.account.createdAt ? r.account.id : accounts ? "Not among the accounts now (closed, or older than this page reads)" : "Who this is could not be read just now"}</span>}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-ink-700`}>{r.account.createdAt ? shortDay(r.account.createdAt) : ""}</td>
                      <td className={TD}>{did ? <Runs worked={r.did.analyses} failed={r.did.analysesFailed} asked={r.did.analysesAsked} mark="analyze" /> : UNREAD}</td>
                      <td className={TD}>{did ? <Runs worked={r.did.quick} failed={r.did.quickFailed} mark="quick" /> : UNREAD}</td>
                      <td className={`${TD} text-ink-700`} data-user-also>
                        {!did ? UNREAD : also.length ? also.map((w) => <span key={w} className="block">{w}</span>) : NONE}
                      </td>
                      <td className={TD} data-user-paid>
                        {lines === null && stripe ? (
                          UNREAD
                        ) : r.payments > 0 ? (
                          <>
                            <span className="tabular block font-bold text-ink-950">{dollars(r.paid)}</span>
                            {r.back > 0 && (
                              <span className="block text-xs font-semibold text-bad" data-user-back>
                                {r.back >= r.paid ? "All of it went back" : `${dollars(r.back)} of it went back`}
                              </span>
                            )}
                            {r.whats.map((w) => (
                              <span key={w.what} className="block text-xs text-ink-700">
                                {WHAT_LABEL[w.what]}
                                {w.times > 1 ? ` × ${w.times}` : ""}
                              </span>
                            ))}
                          </>
                        ) : (
                          <span className="text-ink-300">Nothing</span>
                        )}
                        {r.plan && (
                          <span className="mt-1 inline-block rounded-full bg-good-soft px-2 py-0.5 text-[11px] font-bold text-good" data-user-plan>
                            On the monthly plan{r.plan.priceCents ? ` · ${dollars(r.plan.priceCents)} a month` : ""}
                            {r.plan.stopping ? " · stops at the month's end" : ""}
                          </span>
                        )}
                      </td>
                      <td className={`${TD} whitespace-nowrap pr-4 text-ink-700`}>{!lastSeen ? UNREAD : r.lastSeenAt ? shortDay(r.lastSeenAt) : <span className="text-ink-300">Not seen</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {did === null && rows.length > 0 && <p className="text-xs font-semibold text-bad">What the accounts did could not be read just now. Open this page again in a minute.</p>}
      </section>

      <section aria-labelledby="users-runs" className="flex flex-col gap-3.5" data-users-runs>
        <h2 id="users-runs" className="text-[19px] font-bold tracking-[-0.03em] text-ink-950">
          Their analyses, one by one
        </h2>
        {runs === null ? (
          <p className="text-sm text-ink-500">The analyses could not be read just now.</p>
        ) : runs.length === 0 ? (
          <p className="text-sm text-ink-500">{accounts ? "Nobody has run an analysis yet." : "The accounts could not be listed just now, so their analyses cannot be either."}</p>
        ) : (
          <>
            {failuresByWhy(runs, now).length > 0 && (
              <div className="rounded-[14px] border border-bad-line bg-bad-soft px-4 py-3.5" data-runs-why>
                <p className="text-sm font-bold text-bad">Why they failed</p>
                <ul className="mt-1.5 flex flex-col gap-1 text-sm leading-relaxed text-ink-900">
                  {failuresByWhy(runs, now).map((f) => (
                    <li key={f.words}>
                      <strong className="tabular font-bold">{n(f.n)} ×</strong> {f.words}
                      {f.help && <span className="block text-xs text-ink-700">{f.help}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="overflow-x-auto rounded-[14px] border border-ink-200 bg-white">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-[#f6f7f3] text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
                  <tr>
                    <th className={`${TH} pl-4`}>When</th>
                    <th className={TH}>Person</th>
                    <th className={TH}>What kind</th>
                    <th className={`${TH} pr-4`}>How it went</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {runs.map((r: Run) => {
                    const person = who(r.userId);
                    const result = runResult(r, now);
                    return (
                      <tr key={r.id} data-run={r.status}>
                        <td className={`${TD} whitespace-nowrap pl-4 text-ink-700`}>{when(r.at)}</td>
                        <td className={`${TD} max-w-[260px]`}>
                          <span className="block break-words font-semibold text-ink-950">{person?.name ?? person?.email ?? "Account"}</span>
                          {person?.name && person.email && <span className="block break-all text-xs text-ink-500">{person.email}</span>}
                        </td>
                        <td className={TD}>{runKindWords(r)}</td>
                        <td className={`${TD} pr-4`}>
                          <span className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${LOOK[result.look]}`}>{result.words}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {runs.length === RUNS_SHOWN && <p className="text-xs text-ink-500">The newest {n(RUNS_SHOWN)} are listed; the table above counts them all.</p>}
          </>
        )}
      </section>

      {stripe && lines !== null && totals && (
        <section aria-labelledby="money-where" className="card flex flex-col gap-3 p-5 sm:p-6" data-money-where>
          <h2 id="money-where" className="text-[19px] font-bold tracking-[-0.03em] text-ink-950">
            Has the money come?
          </h2>
          <p className="text-sm leading-relaxed text-ink-700" data-money-arrived>
            {totals.payments === 0 ? (
              "Nobody has paid yet, so there is no money to wait for."
            ) : (
              <>
                Of the <strong className="tabular font-bold text-ink-950">{dollars(totals.kept)}</strong> kept, <strong className="tabular font-bold text-ink-950">{dollars(totals.arrived)}</strong> has reached your Stripe balance
                {totals.onItsWay !== 0 ? (
                  <>
                    {" "}
                    and <strong className="tabular font-bold text-ink-950">{dollars(totals.onItsWay)}</strong> is still on its way to it (Stripe takes a few days to clear a payment)
                  </>
                ) : null}
                .{totals.kept - totals.arrived - totals.onItsWay !== 0 ? " For the rest, Stripe has not said yet." : ""}
              </>
            )}
          </p>
          {balance ? (
            <p className="text-sm leading-relaxed text-ink-700" data-money-balance>
              In your Stripe balance now: <strong className="tabular font-bold text-ink-950">{dollars(balance.available)}</strong> ready to go to your bank, <strong className="tabular font-bold text-ink-950">{dollars(balance.pending)}</strong> still clearing.
            </p>
          ) : (
            <p className="text-sm text-ink-500" data-money-balance-unread>
              The Stripe balance could not be read just now.
            </p>
          )}
          {payouts === null ? (
            <p className="text-sm text-ink-500">The payouts to your bank could not be read just now.</p>
          ) : payouts.length === 0 ? (
            <p className="text-sm text-ink-700" data-money-no-payouts>
              Stripe has not sent anything to your bank yet.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm text-ink-700" data-money-payouts>
              {payouts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-money-payout={p.status}>
                  <span className="tabular font-bold text-ink-950">{dollars(p.amount)}</span>
                  <span>{stripeDay(p.arrival)}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${p.status === "paid" ? LOOK.good : p.status === "failed" || p.status === "canceled" ? LOOK.bad : LOOK.wait}`}>{payoutWords(p.status)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-500">The balance and what goes to your bank are your whole Stripe account&apos;s: if anything else is sold through it, that is in them too.</p>
        </section>
      )}

      {stripe && lines !== null && (
        <details className="group rounded-[14px] border border-ink-200 bg-white" data-money-all>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-[15px] font-bold text-ink-950 [&::-webkit-details-marker]:hidden">
            <span>
              Every payment <span className="tabular font-medium text-ink-500">({n(lines.length)})</span>
            </span>
            <Icon name="chevron-down" className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-3 border-t border-ink-100 p-5">
            {lines.length === 0 ? (
              <p className="text-sm text-ink-500">No payment yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-[12px] border border-ink-200">
                <table className="w-full min-w-[980px] text-left text-sm">
                  <thead className="bg-[#f6f7f3] text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
                    <tr>
                      <th className={`${TH} pl-4`}>When</th>
                      <th className={TH}>Person</th>
                      <th className={TH}>Paid for</th>
                      <th className={TH}>How</th>
                      <th className={`${TH} text-right`}>Amount</th>
                      <th className={`${TH} text-right`}>Stripe&apos;s fee</th>
                      <th className={`${TH} text-right`}>Kept</th>
                      <th className={TH}>State</th>
                      <th className={`${TH} pr-4`}>The money</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {lines.slice(0, LIST_MAX).map((l) => {
                      const person = who(l.userId);
                      const state = stateOf(l);
                      return (
                        <tr key={l.id} className={l.own ? "bg-[#f6f7f3]" : undefined} data-money-payment={l.what} data-money-own={l.own ? "yes" : undefined}>
                          <td className={`${TD} whitespace-nowrap pl-4 text-ink-700`}>{when(l.at)}</td>
                          <td className={`${TD} max-w-[220px]`}>
                            <span className="block break-words font-semibold text-ink-950">{l.own ? "You (an admin)" : (person?.name ?? person?.email ?? "Account")}</span>
                            {l.own && <span className="mt-1 inline-block rounded bg-ink-950 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Not counted</span>}
                          </td>
                          <td className={TD}>{l.whatWords}</td>
                          <td className={`${TD} text-ink-700`}>{l.way ?? "Not known"}</td>
                          <td className={`${TD} tabular text-right font-semibold text-ink-950`}>{dollars(l.amount)}</td>
                          <td className={`${TD} tabular text-right text-ink-700`}>{l.status !== "paid" ? "" : l.fee === null ? "Not yet known" : dollars(l.fee)}</td>
                          <td className={`${TD} tabular text-right font-bold text-ink-950`}>{l.status === "paid" ? dollars(moneyOf(l).kept) : ""}</td>
                          <td className={TD}>
                            <span className={`inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${LOOK[state.look]}`} data-money-state>
                              {state.words}
                            </span>
                          </td>
                          <td className={`${TD} pr-4 text-ink-700`}>{whereWords(l, stripeDay) ?? ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-col gap-1 text-xs text-ink-500" data-money-notes>
              {lines.length > LIST_MAX && (
                <p>
                  The newest {n(LIST_MAX)} of {n(lines.length)} payments are listed; the numbers above count them all.
                </p>
              )}
              {ownLines.length > 0 && (
                <p data-money-own-note>
                  {n(ownLines.length)} {ownLines.length === 1 ? "payment is" : "payments are"} an admin&apos;s own ({dollars(totalsOf(ownLines).paid)} paid): listed here, in none of the numbers.
                </p>
              )}
              {totals && (totals.failed > 0 || totals.pending > 0) && (
                <p data-money-failed-note>
                  {totals.failed > 0 ? `${n(totals.failed)} ${totals.failed === 1 ? "try to pay was" : "tries to pay were"} declined` : ""}
                  {totals.failed > 0 && totals.pending > 0 ? "; " : ""}
                  {totals.pending > 0 ? `${n(totals.pending)} ${totals.pending === 1 ? "payment is" : "payments are"} not settled yet` : ""}. No money moved for {totals.failed + totals.pending === 1 ? "it" : "them"}.
                </p>
              )}
              {!!charges?.otherCurrency && (
                <p>
                  {n(charges.otherCurrency)} {charges.otherCurrency === 1 ? "payment" : "payments"} in another currency {charges.otherCurrency === 1 ? "is" : "are"} left out.
                </p>
              )}
              {!!charges?.gone && (
                <p data-money-gone>
                  {n(charges.gone)} {charges.gone === 1 ? "customer is" : "customers are"} no longer at Stripe: nothing of {charges.gone === 1 ? "theirs" : "them"} is there to read.
                </p>
              )}
              <p>Only the payments of RenoFlip&apos;s own customers are read: anything else on the Stripe account is not looked at.</p>
              <p>To refund a payment, or to see its receipt, open it in your Stripe dashboard. Nothing on this page changes anything.</p>
            </div>
          </div>
        </details>
      )}

      <details className="group rounded-[14px] border border-ink-200 bg-white" data-money-how>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-[15px] font-bold text-ink-950 [&::-webkit-details-marker]:hidden">
          <span>How these numbers work</span>
          <Icon name="chevron-down" className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" />
        </summary>
        <ul className="flex list-disc flex-col gap-1.5 border-t border-ink-100 py-4 pl-9 pr-5 text-sm leading-relaxed text-ink-700">
          <li>
            <strong className="font-semibold text-ink-950">Users</strong>: every account that signed up, your own (the admins&apos;) left out.
          </li>
          <li>
            <strong className="font-semibold text-ink-950">Full analysis</strong>: a house&apos;s photos read by the AI, with the renovation and the deal worked out. <strong className="font-semibold text-ink-950">Quick numbers</strong>: the deal worked out from numbers typed in, no photos.
          </li>
          <li>
            <strong className="font-semibold text-ink-950">Worked</strong>: it gave the person a result. <strong className="font-semibold text-ink-950">Failed</strong>: it did not (the AI gave no answer, something went wrong after it answered, or it never finished). <strong className="font-semibold text-ink-950">Stopped at a question</strong>: the listing site would not let RenoFlip read the link, RenoFlip asked the person how much work the house needs (or its address or price), and they did not go on. It is said only for someone who got no result.
          </li>
          <li>
            <strong className="font-semibold text-ink-950">Paid in</strong>: every payment that went through, read from Stripe. <strong className="font-semibold text-ink-950">Kept</strong>: that, less refunds, disputes and Stripe&apos;s fees.
          </li>
          <li>
            <strong className="font-semibold text-ink-950">Every month, as things stand</strong>: what the people on a paid monthly plan pay each month. It is what to expect next month, not money already here.
          </li>
        </ul>
      </details>
    </div>
  );
}
