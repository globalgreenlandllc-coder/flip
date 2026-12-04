import { auth, currentUser } from "@clerk/nextjs/server";
import { ContactForm } from "@/components/support/contact-form";
import { EmailUs } from "@/components/support/email-us";
import { MyMessages } from "@/components/support/my-messages";
import { myTicket, type MyTicket } from "@/lib/api/support";
import { legalContact } from "@/lib/legal";
import { supportStore } from "@/lib/support/server";
import { isKind } from "@/lib/support/ticket";

export const metadata = { title: "Contact us" };
export const dynamic = "force-dynamic";

/** The most of a person's own messages the page lists. */
const MINE_MAX = 30;

/**
 * Contact us (2026-12-03, the owner: "in accounts, for the user, a contact us with the email, and create a ticket if
 * something does not work"): write to us from inside the app, see our address, and see your messages with our
 * answers. Opened from the sidebar's Account links and the account menu; an error page opens it with
 * `?about=problem` (app/app/error.tsx).
 */
export default async function ContactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, user, params] = await Promise.all([auth(), currentUser(), searchParams]);
  const about = Array.isArray(params.about) ? params.about[0] : params.about;
  const email = user?.primaryEmailAddress?.emailAddress ?? null;
  const contact = legalContact();

  // A list that cannot be read is left off: the form still sends.
  let tickets: MyTicket[] = [];
  if (userId) {
    try {
      tickets = (await supportStore.listOf(userId, MINE_MAX)).map(myTicket);
    } catch (err) {
      console.error("[support] a person's messages could not be read", err instanceof Error ? err.name : err);
    }
  }

  return (
    <div className="max-w-3xl space-y-7" data-contact-page>
      <div>
        <p className="eyebrow mb-2.5">A person reads every message</p>
        <h1 className="page-title">Contact us</h1>
        <p className="page-lede">Ask a question, tell us what is not working, or say what RenoFlip should do better. Each message gets a ticket number, so nothing is lost.</p>
      </div>
      <ContactForm email={email} contact={contact} about={isKind(about) ? about : null} />
      <EmailUs contact={contact} />
      <MyMessages tickets={tickets} />
    </div>
  );
}
