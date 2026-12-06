import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ContactAddress, LegalPageFrame, PolicyLink, Points, type LegalSection } from "@/components/legal/legal-page";
import { KEEP_DAYS as VISIT_KEEP_DAYS } from "@/lib/visits/visit";
import { KEEP_UNSAVED_DAYS } from "@/lib/pictures/keep";
import { REPORT_CREDIT_MONTHS } from "@/lib/plans/settings";
import { pageMetadata, publicTitle } from "@/lib/seo/site";

/*
 * The Privacy Policy (2026-11-30; lib/legal.ts). Each line is what the code does, and where:
 *   - the account: Clerk (app/layout.tsx ClerkProvider; email and name read in app/app/layout.tsx, lib/admin/access.ts,
 *     and given to Stripe as the customer's email in lib/billing/stripe.ts createCustomer);
 *   - photos and the house's facts (address, size, rooms, year) read by Anthropic (lib/vision/analyze-photos.ts);
 *   - a room's photo sent to OpenAI to draw a picture (lib/pictures/openai.ts); pictures and that photo kept in Vercel
 *     Blob, private (lib/pictures/storage.ts); unsaved ones older than KEEP_UNSAVED_DAYS deleted only when that person
 *     next makes a picture (lib/api/pictures.ts, lib/pictures/cleanup.ts: no scheduled job);
 *   - RentCast asked by address and by area (lib/data/rentcast.ts, house-data.ts, deal-finder.ts; for-sale.ts: the
 *     home of a link its site refused, by the address the link gives, 2026-12-05): its answers kept
 *     1 to 30 days, shared, with no account on them; a listing's agent and office (name, phone, email) as the listing
 *     publishes them, shown on the home (lib/listing/contact.ts), carried in a full analysis' link sealed with its market
 *     (lib/listing/listing-market.ts) and kept in a saved deal (lib/api/save-deal.ts); the owner's name in a record is
 *     never read or kept; each request
 *     counted against the person who caused it (model DataRequest: no address);
 *   - listing pages fetched by RenoFlip's server from the link given (lib/listing, lib/net/safe-fetch.ts), Estately by
 *     address (lib/listing/resolve.ts), listing photos fetched through RenoFlip (lib/api/listing-photo.ts) and loaded
 *     by the browser straight from the listing sites (components/analyzer.tsx, report/result-view.tsx, room-views.tsx);
 *   - the browser button (extension/): content scripts only on Zillow, Redfin, Realtor.com and Trulia listing pages,
 *     host permissions for those four, the person's own session, a background tab when a plain read is refused
 *     (background.js: its own tab only, by id), no "tabs" permission since version 0.4.1 (manifest.json), and it talks
 *     only to RenoFlip's own pages (content-app.js);
 *   - visits (lib/visits/visit.ts, prisma/schema.prisma Visit): no internet address stored, no cookie, two codes of the
 *     day (address and browser; address alone), the city centre to about a kilometre, which network's click id (never
 *     the id), the account when signed in, kept VISIT_KEEP_DAYS; the route reads the address to make the codes
 *     (app/api/visit/route.ts);
 *   - where an account first came from (lib/visits/signup-source.ts, prisma/schema.prisma SignupSource, 2026-12-01): read
 *     once from the visit the account was made on and kept with the account: the source's name, the campaign tags,
 *     which network's click id (never the id), the site that sent it, the first page and its time; no address, no code
 *     of the day; deleted with the account's data on request;
 *   - usage records (model UsageRun): kind, status, the listing site's host, number of photos, AI model and tokens, time,
 *     and since 2026-12-05 why a run gave no result, as a code (lib/usage/why.ts: never the person's own text);
 *   - Stripe: the card stays at Stripe; RenoFlip keeps the Stripe customer id, plans and purchases (lib/billing,
 *     prisma/schema.prisma Billing*); Admin → Users & money (2026-12-04, lib/admin/money-read.ts) reads each payment
 *     of RenoFlip's own customers from Stripe as the page opens (date, amount, fee, refunds, the way of paying by its
 *     kind and a card's brand, never its digits: lib/admin/money.ts wayWords) and keeps none of it;
 *   - browser storage: two kinds of note (lib/finder/hand-off.ts: a pressed Full analysis or Home's box for two minutes,
 *     the landing page's box pressed signed out for up to 30 minutes with the listing link, removed once used or when
 *     its time is up, at the next of those pages to open; components/numbers/nudge.tsx); no RenoFlip cookie;
 *   - map pictures from OpenStreetMap or CARTO (lib/map-tiles.ts);
 *   - the Meta Pixel (components/meta-pixel.tsx, 2026-12-03), only when NEXT_PUBLIC_META_PIXEL_ID is set: PageView on
 *     every page, CompleteRegistration once for a new account with the account id as the event id, autoConfig off (no
 *     button or form text read); Meta's own cookie; a note in browser storage that the sign-up was sent; no other
 *     third-party advertising or analytics code (package.json);
 *   - Contact us (2026-12-03; app/app/contact, lib/api/support.ts, prisma/schema.prisma SupportTicket): a message and
 *     its kind kept with the account's id (no email address: the admin page reads it from Clerk), with the page the
 *     person was on (its path only), the window's size, device and browser, the plan and analyses left, the person's
 *     runs of the last two days that did not finish, and what the tab noted going wrong in the two hours before
 *     (components/support/trouble-watch.tsx, lib/support/trouble.ts: a failed request's path and status, an error's
 *     first line with addresses cut at the question mark and long quotes cut short, lib/support/context.ts scrubError,
 *     on the page and again on the server; kept in the tab's own storage, listed on the form, left off when the
 *     person unticks it); the message,
 *     its kind and those details (no name, email or account id) read by Anthropic for the admins
 *     (lib/support/reading.ts); the admin's answer shown back to the person; no email is sent by RenoFlip;
 *   - no handler for a deleted Clerk account: deleting the sign-in leaves RenoFlip's records and a plan, so the page
 *     says to write in.
 * Not confirmed from code, so said in general terms: the region of the database and of Vercel's servers ("the United
 * States"), and the providers' own retention (we point to their policies). Checked line by line against the code by an
 * independent fact-check (2026-11-30).
 */

export const metadata: Metadata = pageMetadata("/privacy", {
  title: publicTitle("Privacy Policy"),
  description: "What RenoFlip collects, why, who processes it for us, how long it is kept, and how to ask for it to be deleted.",
});

const months = (days: number) => Math.round(days / 30.4);

const sections: LegalSection[] = [
  {
    id: "summary",
    title: "The short version",
    body: (
      <Points
        items={[
          "We collect what RenoFlip needs to work: your account, the houses you analyze, the photos and details you give it, and what you save.",
          "To read photos and draw pictures we send them to AI providers; to find sold prices we look up addresses with a data provider. They process it for us, not for themselves.",
          "We do not sell your personal information. RenoFlip counts visits itself (below). To measure our own ads on Facebook and Instagram, the Meta Pixel tells Meta which of our pages you open and that you created an account (below).",
          "You can ask us to see, correct or delete what we keep about you.",
        ]}
      />
    ),
  },
  {
    id: "collect",
    title: "What we collect",
    body: (
      <>
        <p>
          <strong>Your account.</strong> When you sign up, our sign-in provider, Clerk, keeps your email address and your name, and, if you sign in with Google, the name and profile picture Google gives
          it. RenoFlip reads your name and email to show your workspace, to know who runs the site, and to give your email to Stripe when you buy something.
        </p>
        <p>
          <strong>What you give RenoFlip.</strong> The addresses, listing links, listing text, photos and asking prices you give it; the ZIP codes, prices and profit you search for in Find deals; your own
          numbers (&ldquo;My numbers&rdquo;: your lender, closing and selling costs and the like); and the deals and scenarios you save.
        </p>
        <p>
          <strong>What RenoFlip makes for you.</strong> The analysis of a house (the photo reading, the renovation plan, the comparable sales and the deal&apos;s numbers) and the AI pictures you ask for.
        </p>
        <p>
          <strong>Records of use.</strong> For each analysis: when it ran, whether it finished (and, when it gave no result, why, as a short code such as &ldquo;no photos&rdquo;), the listing site it came from, how many photos it read, and how much AI it used. For each data lookup: when it
          was made and by whom (not the address). These count your allowance and what the service costs.
        </p>
        <p>
          <strong>Visits.</strong> RenoFlip counts visits itself. For each page opened it keeps:
        </p>
        <Points
          items={[
            "the page (with any id in it hidden) and the time;",
            "the city, region and country our host reads from your internet address, and the coordinates of that city's centre, rounded to about a kilometre;",
            "the kind of device and a short name of the browser or app (not the browser's full name);",
            "the site that sent you, the campaign tags of the link you came by, and which ad network's click id the link carried (never the id itself);",
            "two codes that change every day: one made from your internet address and browser, one from your internet address alone, so that a visitor is counted once a day; once the day is over they cannot be worked back to an address;",
            "when you are signed in, your account too.",
          ]}
        />
        <p>
          Counting visits never stores your internet address and sets no cookie. Our host and our sign-in provider see your internet address in their own logs, as on any site.
        </p>
        <p data-privacy-signup-source>
          <strong>Where you first came from.</strong> When you create an account, RenoFlip keeps with it where the visit you signed up on came from: the site that sent you, the campaign tags of the
          link you came by (the ad campaign&apos;s name, for example), which ad network&apos;s click id the link carried (never the id itself), and the first page of that visit and its time. It is read
          once from that visit&apos;s pages and not changed after. It keeps no internet address and none of the day&apos;s codes. We use it to know which of our ads and posts bring people who find
          RenoFlip useful. It is kept with your account and deleted with your account&apos;s data when you ask us.
        </p>
        <p data-privacy-meta-pixel>
          <strong>Our ads on Facebook and Instagram.</strong> RenoFlip&apos;s pages carry the Meta Pixel. It tells Meta the address of each RenoFlip page you open, and, once, that you created an
          account, with a number that stands for your account (not your name or email). Meta can link this to your Facebook or Instagram account if you have one, and uses it to tell us how our
          ads do and to show them to people likely to find RenoFlip useful; it handles it under{" "}
          <a href="https://www.facebook.com/privacy/policy/" className="font-semibold text-[#b9411d] underline underline-offset-2">Meta&apos;s Privacy Policy</a>. The pixel reads none of what
          you type and none of your analyses. You can limit it in your Facebook or Instagram ad settings, or with your browser&apos;s tracking protection.
        </p>
        <p>
          <strong>Payments.</strong> Stripe takes your card; RenoFlip never sees or stores your card number. We keep your Stripe customer number, your plan and its status, the single listing analyses you
          bought and used, whether you have used your free first analysis, and refunds or disputes. The people who run RenoFlip can also see each of your payments as Stripe has it: its date and
          amount, what it was for, and the way it was paid (for example &ldquo;Visa card&rdquo;), never a card&apos;s number.
        </p>
        <p data-privacy-messages>
          <strong>Messages.</strong> What you write to us, and our answers. A message you send from Contact us in your workspace comes with a few details, so that we can help without writing back
          to ask: the page you were on, the size of your window, your browser and device, your plan, any analysis of yours that did not finish in the two days before, and what the app saw go
          wrong shortly before (which request to RenoFlip failed, or an error&apos;s first line). The form lists the page and what went wrong before you send, and you can leave them off. A page
          and a request are kept as their address without what follows a question mark (so without a search or a listing&apos;s link), and a web address inside an error&apos;s line is cut the same way.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <Points
        items={[
          "to run RenoFlip for you: to analyze houses, draw pictures, keep your deals and settings, and show them back to you;",
          "to count your free first analysis, your plan's allowances and the single analyses you bought, take payments and handle refunds;",
          "to answer you and support you;",
          "to keep RenoFlip working, secure and fair: to find and fix errors, see how the service is used, stop abuse, and check that its numbers make sense;",
          "to do what the law requires.",
        ]}
      />
    ),
  },
  {
    id: "providers",
    title: "Who processes it for us",
    body: (
      <>
        <p>RenoFlip uses these services to run. Each gets only what its job needs:</p>
        <Points
          items={[
            <>
              <strong>Clerk</strong>: sign-in and accounts (your email, your name, and Google&apos;s sign-in if you use it).
            </>,
            <>
              <strong>Anthropic</strong>: reads a house&apos;s photos, with its address, size, rooms and year built, to describe its condition and the work it needs. It also reads a message you send
              from Contact us, with the details that came with it (not your name or email address), to sort it and to draft an answer for us; a person reads every message and sends every answer.
            </>,
            <>
              <strong>OpenAI</strong>: draws an AI picture of a room when you ask for one, from that room&apos;s photo. By default OpenAI does not train its models on what is sent through its API, and it may keep
              it for up to 30 days to check for abuse.
            </>,
            <>
              <strong>Vercel</strong>: hosts RenoFlip, handles every page and request, and keeps the AI pictures (and the photo each was drawn from) in private storage.
            </>,
            <>
              <strong>Neon</strong>: the database that keeps your account&apos;s records, deals, settings and the records above.
            </>,
            <>
              <strong>RentCast</strong>: public records of properties and sales, and homes for sale. RenoFlip sends it the address of a house you analyze, the area around it, and the ZIP codes you search, never who you are. Its homes for sale name the agent and office that listed each one, with the phone and email the listing publishes: Find deals shows them, and a deal you save from it keeps them. The owner of a property is never read.
            </>,
            <>
              <strong>Stripe</strong>: payments. It gets your email and an account number from us, and takes your card itself.
            </>,
          ]}
        />
        <p>
          <strong>Other sites RenoFlip contacts.</strong> These do not process anything for us, but they see that a request came, as any site does:
        </p>
        <Points
          items={[
            "Listing sites: to read a listing, RenoFlip's server opens the link you give it and fetches its photos from the listing's own site. When a site blocks that, or for a home from Find deals, it looks for the same listing on Estately by its address.",
            "Listing photos: when RenoFlip shows you a listing's photos, your browser loads them straight from the listing site's servers.",
            "Map pictures: the maps in Find deals are drawn from OpenStreetMap or CARTO, which your browser loads straight from them, as with any map on the web.",
          ]}
        />
        <p>
          The providers&apos; own privacy policies apply to what they do. We may also share information when the law requires it, to protect people&apos;s safety or our rights, or with a buyer of RenoFlip if
          it is ever sold, who would keep this policy&apos;s promises.
        </p>
      </>
    ),
  },
  {
    id: "browser-button",
    title: "The browser button and the bookmark",
    body: (
      <>
        <p>
          RenoFlip&apos;s browser button (a Chrome extension) and its &ldquo;Send to RenoFlip&rdquo; bookmark are optional. They read a listing page through your own browser, where the listing site lets you
          in, and hand the page&apos;s photos and details to RenoFlip.
        </p>
        <Points
          items={[
            "The button works only on Zillow, Redfin, Realtor.com and Trulia. It adds an Analyze in RenoFlip button to a listing page there, and reads a page only when you press it, when you give RenoFlip a listing link, or when you ask RenoFlip for a full analysis of a home from Find deals.",
            "It reads the listing with your own session on that site, as you would see it, and when the site will not answer a plain read it may open the listing in a background tab for a few seconds, then close it.",
            "It talks only to RenoFlip's own pages. It cannot see your other tabs or your browsing history, and keeps no history of its own.",
            "The bookmark reads the page you are on only when you click it.",
          ]}
        />
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and browser storage",
    body: (
      <>
        <p>
          Clerk sets the cookies that keep you signed in. Stripe&apos;s checkout pages, which are Stripe&apos;s own, set Stripe&apos;s cookies. The Meta Pixel sets Meta&apos;s cookie, used to measure our ads
          (above). RenoFlip sets no cookie of its own.
        </p>
        <p>
          RenoFlip keeps small notes in your browser&apos;s storage: that you just pressed &ldquo;Full analysis&rdquo; in Find deals or a house&apos;s button on your workspace&apos;s home (for two minutes,
          so the analysis can start by itself), that you chose not to be reminded to set your own numbers, and that your new account was already reported to Meta (so it is
          reported once).
        </p>
        <p data-privacy-trouble-note>
          While you use your workspace, the tab keeps a short note of what went wrong in the last two hours: a request to RenoFlip that failed (which one, and how) or an error on a page (its
          first line). It leaves your browser only with a message you send from Contact us, where the form shows it to you first, and it is gone when you close the tab.
        </p>
        <p data-privacy-landing-note>
          When you press the button in the link box on our home page before you are signed in, the listing link you pasted is kept in your browser for up to 30 minutes, so its analysis can start
          once after you create your account or sign in. It is removed when it is used, or once the 30 minutes are up, the next time you open RenoFlip.
        </p>
      </>
    ),
  },
  {
    id: "keep",
    title: "How long we keep it",
    body: (
      <Points
        items={[
          "Your account, your settings and your saved deals: until you delete them or close your account.",
          `AI pictures, and the photo each was drawn from: with the deal they are saved with, and deleted with it. Pictures on a result you do not save are deleted once they are over ${KEEP_UNSAVED_DAYS} days old, the next time you make a picture; if you do not make another, they stay until you ask us to delete them.`,
          "Other photos you upload are read and not kept. A saved deal keeps the addresses of a listing's photos, not the photos.",
          "Public-record answers from our data provider: from one day to 30 days, shared by everyone and kept with no account on them.",
          `Visits: ${VISIT_KEEP_DAYS} days (about ${months(VISIT_KEEP_DAYS)} months), then deleted.`,
          "Where you first came from: with your account, until you delete your account's data.",
          "Messages you send from Contact us, with their details and our answers: with your account, until you ask us to delete them.",
          `Records of use and of payments: as long as we need them to count your free first analysis, allowances and single analyses (a single analysis bought lasts ${REPORT_CREDIT_MONTHS} months), to keep our accounts and to meet the law.`,
          "Backups made by our providers can keep a copy for a short time after something is deleted.",
        ]}
      />
    ),
  },
  {
    id: "who-sees",
    title: "Who can see your deals",
    body: (
      <p>
        You, and the people who run RenoFlip, who can see saved deals, AI pictures and the photos they were made from, and visits, to support you and to check the service. Nobody else. We do not publish
        your deals or show them to other users.
      </p>
    ),
  },
  {
    id: "rights",
    title: "Your choices and rights",
    body: (
      <>
        <Points
          items={[
            "In your workspace you can see and delete your saved deals, export a result, and see and change your own numbers.",
            <>
              You can ask us for a copy of what we keep about you, to correct it, or to delete it and close your account, by writing to <ContactAddress />. We answer within 30 days, and we may ask
              you to confirm it is your account.
            </>,
            <>
              Deleting your sign-in under Manage account does not delete what RenoFlip keeps or cancel a plan. To have everything deleted, write to <ContactAddress /> from your account&apos;s email; cancel a
              plan in <Link href="/app/billing" className="font-semibold text-[#b9411d] underline underline-offset-2">Plan &amp; billing</Link> first.
            </>,
            "Some records we must keep for a time after an account is closed, for example records of payments, and we keep those only for that.",
          ]}
        />
        <p>
          Depending on where you live, the law may give you further rights over your information. We honor them, and we will not treat you differently for using them. RenoFlip does not sell personal
          information. The Meta Pixel (above) may count as sharing for advertising under some states&apos; laws; to opt out of it, write to <ContactAddress /> and use your browser&apos;s
          tracking protection or your Facebook ad settings.
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        RenoFlip uses encrypted connections, keeps AI pictures and their photos in private storage, signs the links it gives to a listing&apos;s photos, and lets only the people who run it see other
        people&apos;s deals. No service can promise perfect security; if we learn of a breach that affects you, we will tell you as the law requires.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: <p>RenoFlip is not for anyone under 18, and we do not knowingly collect information about children. If you think a child has given us information, write to us and we will delete it.</p>,
  },
  {
    id: "where",
    title: "Where your information is kept",
    body: <p>RenoFlip is run from the United States, and your information is kept and processed in the United States by us and the providers above.</p>,
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        When we change this policy, we change the date at the top of this page, and when a change matters we tell you on the site or by email before it applies. The <PolicyLink page="terms" /> say more
        about changes.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        Questions or requests about your information: <ContactAddress />.
      </p>
    ),
  },
];

export default async function PrivacyPage() {
  // The contact address and the business name are read from the settings as they are now, on each request.
  await connection();
  return (
    <LegalPageFrame
      page="privacy"
      intro={<p>This policy says what RenoFlip collects about you, why, who processes it for us, how long we keep it, and what you can ask us to do with it.</p>}
      sections={sections}
    />
  );
}
