import Link from "next/link";
import type { PathStep } from "@/lib/usage/progress";
import { Icon } from "@/components/ui/icon";

const STATE = {
  done: { card: "border-good-line bg-good-soft", badge: "bg-good text-white", chip: "bg-white text-good border border-good-line" },
  next: { card: "border-ink-950 bg-white shadow-[0_10px_26px_#10182012]", badge: "bg-orange text-[#111416]", chip: "bg-ink-950 text-white" },
  later: { card: "border-ink-200 bg-white", badge: "bg-[#eceee9] text-ink-700", chip: "bg-[#eceee9] text-ink-700" },
} as const;

/**
 * The four steps RenoFlip is made of, as a numbered list: which the person has done (from their own data,
 * lib/usage/progress.ts pathSteps), which comes next, and where each one happens. Every state is said in words
 * ("Done", "Start here", "Next", "Later"), never by the colour alone; the step that comes next is the list's current
 * step for a screen reader.
 */
export function HomePath({ steps }: { steps: PathStep[] }) {
  const done = steps.filter((s) => s.state === "done").length;
  // Someone who has been through all four needs no explaining: the steps become one short row, each still a link.
  if (done === steps.length) {
    return (
      <section aria-labelledby="path-title" data-home-path data-done={done} data-compact="true">
        <h2 id="path-title" className="text-xl font-bold tracking-tight text-ink-900">
          How a deal comes together
        </h2>
        <p className="mt-1 text-sm text-ink-500">Four steps, in order. You have been through all of them.</p>
        <ol className="mt-4 grid gap-px overflow-hidden rounded-[14px] border border-good-line bg-good-line sm:grid-cols-2 xl:grid-cols-4">
          {steps.map((s) => (
            <li key={s.key} className="flex min-w-0 items-start gap-3 bg-good-soft p-4" data-home-step={s.key} data-state={s.state}>
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-good text-white" aria-hidden>
                <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.8} />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold leading-snug text-ink-900">
                  <span className="sr-only">Step {s.n}, </span>
                  <span className="sr-only" data-step-state>
                    {s.stateWords}:{" "}
                  </span>
                  {s.title}
                </h3>
                {s.note && (
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-700" data-step-note>
                    {s.note}
                  </p>
                )}
                <Link href={s.href} className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-ink-950 underline-offset-4 hover:underline" data-step-go>
                  {s.go} <Icon name="chevron-right" className="h-3.5 w-3.5" />
                </Link>
              </div>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  return (
    <section aria-labelledby="path-title" data-home-path data-done={done}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="path-title" className="text-xl font-bold tracking-tight text-ink-900">
            How a deal comes together
          </h2>
          <p className="mt-1 text-sm text-ink-500">Four steps, in order. {done === steps.length ? "You have been through all of them." : done === 0 ? "None done yet." : `${done} of ${steps.length} done.`}</p>
        </div>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s) => {
          const look = STATE[s.state];
          return (
            <li key={s.key} aria-current={s.state === "next" ? "step" : undefined} className={`flex min-w-0 flex-col rounded-[14px] border p-4 sm:p-5 ${look.card}`} data-home-step={s.key} data-state={s.state}>
              <div className="flex items-center justify-between gap-2">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${look.badge}`} aria-hidden>
                  {s.state === "done" ? <Icon name="check" className="h-4 w-4" strokeWidth={2.6} /> : s.n}
                </span>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] ${look.chip}`} data-step-state>
                  {s.stateWords}
                </span>
              </div>
              <h3 className="mt-3.5 text-[16px] font-bold leading-snug tracking-tight text-ink-900">
                <span className="sr-only">Step {s.n}: </span>
                {s.title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-700">{s.what}</p>
              {s.note && (
                <p className="mt-2 text-xs font-semibold leading-relaxed text-ink-900" data-step-note>
                  {s.note}
                </p>
              )}
              <Link href={s.href} className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-bold text-ink-950 underline-offset-4 hover:underline" data-step-go>
                {s.go} <Icon name="chevron-right" className="h-4 w-4" />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
