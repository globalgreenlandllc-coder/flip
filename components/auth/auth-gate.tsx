"use client";

/**
 * RenoFlip's own forms need the sign-in service's script before they can do anything (2026-12-03): while it loads,
 * the shapes of the form to come under the heading it will have; if it cannot load, that is said plainly with a way to
 * try again; once it is there, the form. After ten seconds of loading the page says so in words: a script a network
 * blocked never reports that it failed.
 */
import { useEffect, useState } from "react";
import { ClerkFailed, ClerkLoaded, ClerkLoading } from "@clerk/nextjs";

const SLOW_AFTER_MS = 10_000;
const Bar = ({ className }: { className: string }) => <span className={`block rounded-[10px] bg-[#e9ecf1] motion-safe:animate-pulse ${className}`} />;

function Reload() {
  return (
    <button type="button" onClick={() => window.location.reload()} className="mt-3 inline-flex h-10 items-center rounded-[8px] border border-[#cfd5d0] bg-white px-3.5 text-sm font-semibold text-[#141820] hover:border-[#141820]" data-auth-reload>
      Load the page again
    </button>
  );
}

function Loading({ title, subtitle, fields }: { title: string; subtitle: string; fields: number }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div data-auth-skeleton>
      <header className="mb-7" data-auth-heading>
        <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]">{title}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#596170]">{subtitle}</p>
      </header>
      <div className="space-y-5" aria-hidden>
        <Bar className="h-12" />
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-[#e3e7e4]" />
          <span className="h-2.5 w-5 rounded bg-[#e9ecf1]" />
          <span className="h-px flex-1 bg-[#e3e7e4]" />
        </div>
        {Array.from({ length: fields }, (_, i) => (
          <div key={i} className="space-y-2">
            <Bar className="h-3.5 w-28" />
            <Bar className="h-12" />
          </div>
        ))}
        <Bar className="h-12" />
      </div>
      <p className="sr-only" role="status">
        The form is loading.
      </p>
      <noscript>
        <p className="mt-5 rounded-[10px] border border-[#dfe3e8] bg-[#f3f5f8] p-3.5 text-sm text-[#3d4452]" data-auth-noscript>
          This form needs JavaScript. Turn it on in your browser, then load this page again.
        </p>
      </noscript>
      {slow && (
        <div className="mt-5 rounded-[10px] border border-[#dfe3e8] bg-[#f3f5f8] p-3.5 text-sm text-[#3d4452]" role="status" data-auth-slow>
          <p>The form is taking longer than usual to load. Check your connection, or load the page again.</p>
          <Reload />
        </div>
      )}
    </div>
  );
}

export function AuthGate({ title, subtitle, fields = 2, children }: { title: string; subtitle: string; /** How many fields the form to come has, for its shapes. */ fields?: number; children: React.ReactNode }) {
  return (
    <>
      <ClerkLoading>
        <Loading title={title} subtitle={subtitle} fields={fields} />
      </ClerkLoading>
      <ClerkFailed>
        <header className="mb-6" data-auth-heading>
          <h1 className="text-[28px] font-bold leading-[1.1] tracking-[-0.045em] text-[#141820]">{title}</h1>
        </header>
        <div className="rounded-[10px] border border-[#e9b9af] bg-[#fdf0ed] p-4 text-sm leading-relaxed text-[#7d2014]" role="alert" data-auth-failed>
          <p className="font-bold">The form could not load.</p>
          <p className="mt-1.5">RenoFlip&apos;s sign-in service did not answer. Nothing you typed was sent. Check your connection and load the page again.</p>
          <Reload />
        </div>
      </ClerkFailed>
      <ClerkLoaded>{children}</ClerkLoaded>
    </>
  );
}
