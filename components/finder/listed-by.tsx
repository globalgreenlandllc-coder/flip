"use client";

/**
 * Who listed the home, to call about an offer right away (2026-12-01, the owner's "Agent's name + phone"): "Listed by
 * Robin Madeup (Madeup Realty) · (425) 555-0100 · robin@…", the phone a link a phone dials, the email one that writes;
 * the office's phone or email said to be the office's where the agent is named. On a Find deals card and row, and in a
 * full analysis' purchase panel (the agent carried, sealed, with the market). Nothing where RentCast gave no one. The
 * name is isolated from the numbers beside it (a name written right to left never turns them around), and a press on
 * it is not a press on the card around it.
 */
import type { ListingContact } from "@/lib/listing/contact";
import { listedBy, phoneWords, telHref } from "@/lib/listing/contact";

const LOOKS = {
  card: "mt-3 text-xs text-ink-600",
  row: "mt-1 whitespace-normal text-xs text-ink-500",
  lab: "mt-3 text-sm text-ink-700",
} as const;

export function ListedBy({ agent, office, look = "card", note }: { agent?: ListingContact | null; office?: ListingContact | null; look?: keyof typeof LOOKS; /** Said after it (where it came from). */ note?: string }) {
  const said = listedBy(agent, office);
  if (!said) return null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const whose = (of: "agent" | "office") => (of === "office" && said.agentNamed ? "office " : "");
  return (
    <p className={LOOKS[look]} data-listed-by onClick={stop}>
      Listed by{" "}
      <bdi className="font-semibold text-ink-800" data-listed-by-who>
        {said.who}
      </bdi>
      {said.phone && (
        <>
          {" · "}
          {whose(said.phone.of)}
          <a href={telHref(said.phone.number)} dir="ltr" className="font-semibold underline decoration-ink-300 underline-offset-2" data-listed-by-phone>
            {phoneWords(said.phone.number)}
          </a>
        </>
      )}
      {said.email && (
        <>
          {" · "}
          {whose(said.email.of)}
          <a href={`mailto:${said.email.address}`} dir="ltr" className="underline decoration-ink-300 underline-offset-2" data-listed-by-email>
            {said.email.address}
          </a>
        </>
      )}
      {note ? <span className="text-ink-500"> {note}</span> : null}
    </p>
  );
}
