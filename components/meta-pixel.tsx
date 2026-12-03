"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { META_PIXEL_ID, justMade } from "@/lib/visits/meta-pixel";

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[][]; push?: unknown; loaded?: boolean; version?: string };
type Win = Window & { fbq?: Fbq; _fbq?: Fbq };

/** Meta's base code, as a function: a queue that takes calls at once, and fbevents.js loaded to send them. */
function loadPixel(id: string) {
  const w = window as Win;
  if (w.fbq) return;
  const n: Fbq = (...args) => (n.callMethod ? n.callMethod(...args) : n.queue!.push(args));
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  w.fbq = w._fbq = n;
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(s);
  n("set", "autoConfig", false, id);
  n("init", id);
}

const fbq = (...args: unknown[]) => (window as Win).fbq?.(...args);

/**
 * Meta's pixel (lib/visits/meta-pixel.ts): PageView on every page, and CompleteRegistration once when a new account
 * opens its first page. Automatic event detection is off (autoConfig), so Meta reads no button or form text; only
 * these two events are sent. The account's id is the event id, so a server-side copy can be matched to it later.
 * The effects run in this order, so the pixel is always set up before an event is sent.
 */
export function MetaPixel() {
  const pathname = usePathname();
  const { isLoaded, isSignedIn, user } = useUser();

  useEffect(() => {
    if (META_PIXEL_ID) loadPixel(META_PIXEL_ID);
  }, []);

  useEffect(() => {
    if (META_PIXEL_ID && pathname) fbq("track", "PageView");
  }, [pathname]);

  useEffect(() => {
    if (!META_PIXEL_ID || !isLoaded || !isSignedIn || !justMade(user.createdAt, Date.now())) return;
    const key = `rf-meta-reg-${user.id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // No storage: the event id still lets Meta drop a repeat.
    }
    fbq("track", "CompleteRegistration", {}, { eventID: `reg-${user.id}` });
  }, [isLoaded, isSignedIn, user]);

  return null;
}
