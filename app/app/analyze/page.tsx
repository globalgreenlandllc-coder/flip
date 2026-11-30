import { auth } from "@clerk/nextjs/server";
import { Analyzer } from "@/components/analyzer";
import { prefillFromParams } from "@/lib/listing/prefill";
import { limitsFor, limitsFromEnv, usageSummary, type UsageSummary } from "@/lib/usage/limits";
import { isAdminId } from "@/lib/admin/who";
import { prismaUsageStore } from "@/lib/usage/prisma-store";
import { pictureMonth, picturesSetUp } from "@/lib/pictures/setup";
import { Icon } from "@/components/ui/icon";
import { NumbersNudge } from "@/components/numbers/nudge";
import { numbersOf } from "@/lib/numbers/store";
import { MyNumbersProvider } from "@/components/numbers/use-my-numbers";

export const metadata = { title: "Check a house" };
export const dynamic = "force-dynamic";

/** Where this person's month stands. A database that cannot say is no reason to not show the page. */
async function monthSoFar(userId: string): Promise<UsageSummary | null> {
  try {
    return await usageSummary(prismaUsageStore, limitsFor(limitsFromEnv(), await isAdminId(userId)), userId, new Date());
  } catch (err) {
    console.error("[app] could not read usage", err);
    return null;
  }
}

/** A listing link handed over by Home's box (link=): put in the link field, nothing read yet. */
function startLink(params: Record<string, string | string[] | undefined>): string | undefined {
  const given = Array.isArray(params.link) ? params.link[0] : params.link;
  return given && given.length <= 2_000 && /^https?:\/\/\S+$/i.test(given) ? given : undefined;
}

export default async function CheckHousePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ userId }, params] = await Promise.all([auth(), searchParams]);
  const usage = userId ? await monthSoFar(userId) : null;
  const pictures = { enabled: picturesSetUp(), allowance: userId ? await pictureMonth(userId) : null };
  const prefill = prefillFromParams(params);
  const person = userId ? await numbersOf(userId) : null;
  return (
    <div>
      <div className="mb-6">
        <p className="eyebrow mb-2.5">One house, checked</p>
        <h1 className="page-title">Check a house</h1>
        <p className="page-lede max-w-2xl">Paste the listing and add its photos. RenoFlip reads the photos, prices the work, finds what homes like it sold for, and works out what is left for you and the most you can offer.</p>
      </div>
      {/* Offered once to a person who has saved no numbers of their own (lib/numbers); it never blocks the form. */}
      <NumbersNudge saved={person ? person.saved : true} />
      {/* The three things the form asks for, in order: it is one form, and this says where to begin. */}
      <ol className="mb-5 flex flex-col gap-2 text-sm text-ink-700 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2 print:hidden" aria-label="How to check a house" data-check-steps>
        {["Paste the link or add photos", "Check the asking price", "Analyze"].map((step, i) => (
          <li key={step} className="flex items-center gap-2">
            {i > 0 && <Icon name="chevron-right" className="hidden h-4 w-4 text-ink-400 sm:block" />}
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-950 text-xs font-bold text-white" aria-hidden>
              {i + 1}
            </span>
            <span className="font-semibold text-ink-900">
              <span className="sr-only">Step {i + 1}: </span>
              {step}
            </span>
          </li>
        ))}
      </ol>
      <MyNumbersProvider mine={person ? { money: person.money, saved: person.saved } : null}>
        <Analyzer prefill={prefill} startLink={prefill ? undefined : startLink(params)} initialUsage={usage} pictures={pictures} />
      </MyNumbersProvider>
    </div>
  );
}
