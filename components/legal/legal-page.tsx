import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { PublicLinks } from "@/components/public/public-links";
import { LEGAL, LEGAL_TITLES, LEGAL_UPDATED_ON, legalContact, legalName, type LegalPage } from "@/lib/legal";

/**
 * The frame of a policy page (/terms, /privacy, /refunds; lib/legal.ts): the landing page's look (its ink, greys,
 * rules and type), a reading column, the day it was last changed, who runs RenoFlip, where to write, a list of its
 * sections, and the links to the other two. Reachable signed out. Server-rendered on every request, so an override of
 * the contact address and the business name are what Vercel's settings say now.
 */

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

/** The address to write to (lib/legal.ts legalContact: info@renoflip.app, or FLIP_CONTACT_EMAIL's), as a mailto link. */
export function ContactAddress() {
  const email = legalContact();
  return (
    <a href={`mailto:${email}`} className="font-semibold text-[#b9411d] underline underline-offset-2" data-legal-contact>
      {email}
    </a>
  );
}

/** The three pages' links, for a page's foot, the landing page's footer, the sign pages and the workspace. */
export function LegalLinks({ className = "", current }: { className?: string; current?: LegalPage }) {
  return (
    <nav aria-label="Policies" className={className} data-legal-links>
      {(Object.keys(LEGAL) as LegalPage[]).map((k, i) => (
        <span key={k}>
          {i > 0 && <span aria-hidden> · </span>}
          {current === k ? (
            <span aria-current="page" className="font-semibold">
              {LEGAL_TITLES[k]}
            </span>
          ) : (
            <Link href={LEGAL[k]} className="underline-offset-2 hover:text-[#141820] hover:underline" data-legal-link={k}>
              {LEGAL_TITLES[k]}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}

/**
 * "Contact: info@renoflip.app" (or FLIP_CONTACT_EMAIL's): RenoFlip's general address (the owner, 2026-11-30: "use this
 * email to contact us as well"), the address shown as text and as a mailto link, since a mailto link can do nothing on a
 * computer with no mail app.
 */
export function ContactLine({ className = "", label = "Contact" }: { className?: string; label?: string }) {
  const email = legalContact();
  return (
    <p className={className} data-contact>
      {label}:{" "}
      <a href={`mailto:${email}`} className="underline underline-offset-2 hover:text-[#141820]" data-contact-link>
        {email}
      </a>
    </p>
  );
}

export function LegalPageFrame({ page, intro, sections }: { page: LegalPage; intro: React.ReactNode; sections: LegalSection[] }) {
  const name = legalName();
  return (
    <div className="flex min-h-full flex-1 flex-col bg-white text-[#141820]" data-legal-page={page}>
      <header className="mx-auto w-full max-w-[1280px] px-4 sm:px-7">
        <div className="flex h-[76px] items-center justify-between gap-3 border-b border-[#dfe3e8] sm:h-[86px]">
          <Logo size="sm" />
          <Link href="/" className="text-sm font-semibold text-[#3d4452] hover:text-[#141820]">
            Back to RenoFlip
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[760px] flex-1 px-4 pb-20 pt-12 sm:px-7 sm:pt-16">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#5d6574]">RenoFlip</p>
        <h1 className="mt-3 text-balance text-[36px] font-semibold leading-[1.08] tracking-[-0.05em] sm:text-[48px]" data-legal-title>
          {LEGAL_TITLES[page]}
        </h1>
        <p className="mt-4 text-sm text-[#596170]" data-legal-updated>
          Last updated: {LEGAL_UPDATED_ON[page]}
        </p>

        <div className="mt-8 space-y-4 text-[16px] leading-relaxed text-[#2a303b]">{intro}</div>

        <div className="mt-6 rounded-[12px] border border-[#dfe3e8] bg-[#f7f8f6] px-5 py-4 text-sm leading-relaxed text-[#2a303b]" data-legal-who>
          {name ? (
            <p data-legal-operator>
              RenoFlip is operated by <strong>{name}</strong>.
            </p>
          ) : null}
          <p className={name ? "mt-1.5" : ""}>
            Questions, requests and refunds: <ContactAddress />
          </p>
        </div>

        <nav aria-label="On this page" className="mt-10 border-y border-[#dfe3e8] py-5" data-legal-contents>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#141820]">On this page</p>
          <ol className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1.5 text-sm text-[#3d4452] sm:grid-cols-2">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="hover:text-[#141820] hover:underline">
                  {i + 1}. {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="mt-12 scroll-mt-6" data-legal-section={s.id}>
            <h2 className="text-[22px] font-semibold leading-snug tracking-[-0.02em] sm:text-[24px]">
              {i + 1}. {s.title}
            </h2>
            <div className="legal-body mt-4 space-y-4 text-[16px] leading-relaxed text-[#2a303b]">{s.body}</div>
          </section>
        ))}
      </main>

      <footer className="mx-auto w-full max-w-[1280px] px-4 sm:px-7">
        <div className="flex flex-col gap-3 border-t border-[#dfe3e8] py-6 text-xs text-[#626a77] sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getUTCFullYear()} RenoFlip</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <PublicLinks className="[&_a:hover]:text-[#141820]" />
            <LegalLinks current={page} />
          </div>
        </div>
      </footer>
    </div>
  );
}

/** A plain bulleted list in a policy's own type. */
export function Points({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5 marker:text-[#7b8290]">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/** A link to another policy page, in the policies' link colour. */
export function PolicyLink({ page, children }: { page: LegalPage; children?: React.ReactNode }) {
  return (
    <Link href={LEGAL[page]} className="font-semibold text-[#b9411d] underline underline-offset-2">
      {children ?? LEGAL_TITLES[page]}
    </Link>
  );
}
