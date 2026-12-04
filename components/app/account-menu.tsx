"use client";

/**
 * The account menu, in RenoFlip's own look (2026-12-01, the owner: "make better design for sign out … it says Clerk
 * over there, it's ugly"): in place of Clerk's ready-made button, the person's picture (or initials) opens a menu with
 * their name and email, Account & security (Clerk's own window, for the password, email and sessions), My numbers,
 * Plan & billing, Contact us, and Sign out. No "Secured by Clerk" in it.
 *
 * Contact us (2026-12-03) carries a dot, on the picture too, while an answer to one of the person's messages waits
 * to be seen (app/app/contact/page.tsx shows it).
 *
 * At the foot of the sidebar it opens upward; in the phone's top bar, downward. It closes on Escape, a press outside it,
 * a choice, or Tab; the arrow keys move through it, and Escape gives the focus back to the button.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useClerk } from "@clerk/nextjs";
import { Icon, type IconName } from "@/components/ui/icon";

export interface AccountMenuProps {
  name: string;
  email: string | null;
  /** The picture the person signed in with (Clerk's), if any. */
  image: string | null;
  /** Where it sits: the sidebar's foot (opens upward, the name beside it on a wide screen) or the phone's top bar. */
  place: "rail" | "top";
  /** Answers to the person's messages that they have not seen yet. */
  answers?: number;
}

/** The first letters of the name, for a person with no picture. */
function initials(name: string): string {
  const parts = name.replace(/@.*$/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "R") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function Avatar({ name, image, size }: { name: string; image: string | null; size: "sm" | "md" }) {
  const box = size === "sm" ? "h-9 w-9 text-[13px]" : "h-11 w-11 text-sm";
  return image ? (
    // eslint-disable-next-line @next/next/no-img-element -- the sign-in provider's picture, any size; nothing to optimise
    <img src={image} alt="" className={`${box} shrink-0 rounded-full object-cover ring-2 ring-white/10`} referrerPolicy="no-referrer" />
  ) : (
    <span className={`${box} flex shrink-0 items-center justify-center rounded-full bg-orange font-bold text-ink-950`} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function AccountMenu({ name, email, image, place, answers = 0 }: AccountMenuProps) {
  const placeAt = place;
  const { openUserProfile, signOut } = useClerk();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Where the menu stands, against the window: the sidebar clips what overflows it, so the menu is placed over the page.
  const [spot, setSpot] = useState<React.CSSProperties>({});
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) button.current?.focus();
  };

  // Close on a press outside it; Escape closes and gives the focus back. Placed beside the button, in the window.
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(272, window.innerWidth - 16);
      setSpot(
        placeAt === "rail"
          ? { position: "fixed", left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), bottom: window.innerHeight - r.top + 10, width }
          : { position: "fixed", right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 8, width },
      );
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      setSpot({});
    };
  }, [open, placeAt]);

  // Once placed (shown), the first choice takes the focus, so the keys work at once.
  const placed = open && !!spot.position;
  useEffect(() => {
    if (placed) menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [placed]);

  const onKeys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    // Tabbing out of it closes it; the focus moves on as usual.
    if (e.key === "Tab" && open) {
      setOpen(false);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next].focus();
  };

  const leave = async () => {
    setLeaving(true);
    try {
      await signOut({ redirectUrl: "/" });
    } catch {
      setLeaving(false);
    }
  };

  const item = "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-ink-900 transition-colors hover:bg-desk focus-visible:bg-desk";
  const links: { href: string; label: string; icon: IconName }[] = [
    { href: "/app/numbers", label: "My numbers", icon: "sliders" },
    { href: "/app/billing", label: "Plan & billing", icon: "card" },
    { href: "/app/contact", label: "Contact us", icon: "mail" },
  ];

  return (
    <div ref={box} className="relative" onKeyDown={onKeys} data-account-menu>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={answers > 0 ? `Account: ${name}. ${answers === 1 ? "An answer" : `${answers} answers`} from RenoFlip to read.` : `Account: ${name}`}
        // The narrow sidebar shows only the picture: the name on hover. Not on the menu itself.
        title={place === "rail" ? name : undefined}
        onClick={() => setOpen((v) => !v)}
        className={
          place === "rail"
            ? "flex w-full items-center justify-center gap-3 rounded-xl p-1 text-left outline-none transition-colors hover:bg-shell-800 focus-visible:ring-2 focus-visible:ring-orange/60 xl:justify-start xl:px-2 xl:py-1.5"
            : "flex items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-orange/60"
        }
        data-account-button
      >
        <span className="relative shrink-0">
          <Avatar name={name} image={image} size="sm" />
          {answers > 0 && <span className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 bg-orange ${place === "rail" ? "border-shell-950" : "border-white"}`} aria-hidden data-account-dot />}
        </span>
        {place === "rail" && (
          <>
            <span className="hidden min-w-0 flex-1 truncate text-[13px] font-semibold text-shell-text xl:block">{name}</span>
            <Icon name="chevron-down" className={`hidden h-4 w-4 shrink-0 text-shell-muted transition-transform xl:block ${open ? "" : "rotate-180"}`} />
          </>
        )}
      </button>

      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          aria-label="Your account"
          // Hidden until placed: never a frame of it inside the sidebar.
          style={spot.position ? spot : { position: "fixed", visibility: "hidden" }}
          className="z-50 rounded-2xl border border-desk-line bg-white p-2 text-ink-950 shadow-[0_18px_48px_-12px_rgba(16,24,32,0.35)]"
          data-account-panel
        >
          <div className="flex items-center gap-3 px-3 pb-3 pt-2.5">
            <Avatar name={name} image={image} size="md" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold text-ink-950" data-account-name>
                {name}
              </p>
              {email && (
                <p className="truncate text-xs text-ink-500" data-account-email>
                  {email}
                </p>
              )}
            </div>
          </div>
          <div className="border-t border-desk-line pt-1.5">
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                close(false);
                openUserProfile();
              }}
              data-account-item="account"
            >
              <Icon name="user" className="h-[18px] w-[18px] text-ink-500" />
              Account &amp; security
            </button>
            {links.map((l) => (
              <Link key={l.href} href={l.href} role="menuitem" className={item} onClick={() => close(false)} data-account-item={l.href}>
                <Icon name={l.icon} className="h-[18px] w-[18px] text-ink-500" />
                {l.label}
                {l.href === "/app/contact" && answers > 0 && (
                  <span className="ml-auto rounded-full bg-orange px-2 py-0.5 text-[11px] font-bold text-ink-950" data-account-answers>
                    {answers === 1 ? "1 answer" : `${answers} answers`}
                  </span>
                )}
              </Link>
            ))}
          </div>
          <div className="mt-1.5 border-t border-desk-line pt-1.5">
            <button type="button" role="menuitem" className={`${item} text-[#b9411d] hover:bg-[#fff1ea] focus-visible:bg-[#fff1ea]`} onClick={leave} disabled={leaving} data-account-item="sign-out">
              <Icon name="sign-out" className="h-[18px] w-[18px]" />
              {leaving ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
