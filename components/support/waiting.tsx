"use client";

/**
 * The number of tickets that wait, kept the same in the two places an admin sees it (2026-12-03): the sidebar's Admin
 * link, which is the workspace's frame and is drawn when a page is loaded, not again as the admin moves from page to
 * page; and the Messages view on every admin page, which is read anew each time. When an admin page has read a number
 * the frame does not have, the frame is asked for again, once for that number.
 */
import { createContext, useContext, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

const Framed = createContext<number | null>(null);

/** The frame's own number (app/app/layout.tsx), for the pages inside it to compare with. Null: not an admin, or not read. */
export function WaitingFrame({ value, children }: { value: number | null; children: React.ReactNode }) {
  return <Framed.Provider value={value}>{children}</Framed.Provider>;
}

/** On an admin page, with the number that page just read (components/admin/admin-switch.tsx). It draws nothing. */
export function WaitingSync({ n }: { n: number }) {
  const framed = useContext(Framed);
  const router = useRouter();
  const askedFor = useRef<number | null>(null);
  useEffect(() => {
    if (framed === null || framed === n || askedFor.current === n) return;
    askedFor.current = n;
    router.refresh();
  }, [framed, n, router]);
  return null;
}
