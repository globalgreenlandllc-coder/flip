import type { ComponentProps } from "react";
import type { SignIn } from "@clerk/nextjs";

/**
 * How Clerk's sign-in and sign-up forms look inside RenoFlip's own page (components/app/auth-shell.tsx): part of the
 * page, not a widget in a box. Plain data, given to <SignIn appearance> and <SignUp appearance>; the site-wide
 * settings (the font, the orange button, the link colour) stay on the ClerkProvider in app/layout.tsx and apply here
 * too.
 *
 * Every element is styled with a style object, never a class: Clerk writes its own styles outside any CSS layer and
 * Tailwind's utilities are inside one, so a class loses wherever Clerk sets the same property. That is why the card
 * kept its heavy shadow and Clerk's own "Already have an account?" line kept showing under the old settings
 * ("shadow-none", "hidden").
 *
 * What it does:
 *   - `elevation: "flush"` is Clerk's own setting for a form that sits flat on its page: no card border, shadow,
 *     radius or outer padding, no footer background. The card's styles below say the same, so a version of Clerk's
 *     script that does not know the setting still gives no heavy shadow.
 *   - Clerk's header (its title and subtitle) is ALWAYS shown, set like a page heading: left, large, ink. It is the
 *     page's one heading. On the first step its words are RenoFlip's (lib/auth/copy.ts authLocalization, given to
 *     the ClerkProvider), and on every other step and state they are Clerk's own, which is what tells a person what
 *     to do there: type the code, or that sign-ups are closed. The page shows no heading of its own beside it, so
 *     there are never two, and since nothing of Clerk's header is hidden there is never an empty box either (the
 *     review of 2026-11-30: hiding it by the page's address blanked the sign-up page when sign-ups are restricted
 *     or on a waitlist, because that message lives in the header).
 *   - Of the lines in Clerk's footer only two are not shown: "Don't have an account? Sign up" and "Already have an
 *     account? Sign in" (`footerAction__signUp`, `footerAction__signIn`). The page has its own link to the other
 *     page, which carries the place the visitor was going (lib/auth/return-to.ts). Every other footer line stays:
 *     "Use another method", "Get help", the passkey, waitlist and sign-out lines.
 *   - Fields and buttons take the landing page's shapes: 9px corners, 46-48px high, 16px type in a field (a phone
 *     does not zoom into it), a border a person can see (3:1 on white). Focus is the site's own solid ring on fields
 *     and buttons alike (3px, 5.5:1 on white round a field or a bordered button, ink round the orange button).
 *   - "Continue with Google" comes first, as a full-width button with a border.
 *   - A message is coloured by its kind: an error dark red on soft red, a warning brown on soft amber, a note in ink
 *     on grey. An error under a field is dark red, not thin red.
 *   - The CAPTCHA, when Clerk shows one, takes the form's width (`captcha.size: "flexible"`), so it fits a 320px phone.
 *
 * What it leaves alone, on purpose: "Secured by Clerk" and the "Development mode" strip. Neither is hidden with a
 * style. Development mode goes when the site uses a production Clerk instance; "Secured by Clerk" can be switched
 * off in Clerk's dashboard on a paid plan.
 *
 * The real form cannot be drawn on the local stand (Clerk is replaced there), so its look is checked by screenshot
 * on a preview or the live site. AUTH_STYLED_ELEMENTS lists what is styled here, so a miss is easy to find.
 */
export const AUTH_COLORS = {
  ink: "#141820",
  muted: "#596170",
  /** A field's and a secondary button's border: 3:1 on white, so the control's edge can be seen. */
  border: "#8a93a1",
  borderHover: "#596170",
  hair: "#dfe3e8",
  ground: "#ffffff",
  hover: "#f3f5f8",
  /** Text links and the focus ring: 5.5:1 on white. */
  link: "#b9411d",
  orange: "#ff6a3d",
  orangeHover: "#ff7f58",
  onOrange: "#111416",
  danger: "#a3271a",
  dangerSoft: "#fbe9e5",
  dangerLine: "#e2a195",
  warning: "#5f4307",
  warningSoft: "#fdf5e3",
  warningLine: "#e6cf96",
} as const;

const C = AUTH_COLORS;
const RADIUS = "9px";
/**
 * The ring on a focused field or bordered button: the site's own (app/globals.css :focus-visible), a solid 3px line in
 * the link colour, 5.5:1 on white, with the control's edge turned to ink. Solid, because a soft halo alone (1.45:1)
 * cannot be seen by everyone.
 */
const RING = `3px solid ${C.link}`;
const FOCUS = { borderColor: C.ink, outline: RING, outlineOffset: "2px", boxShadow: "none" } as const;
/**
 * The size of the page's heading. Clerk's header is set to it, and so are the same words the page shows in the same
 * place while the form loads (components/app/auth-panel.tsx), so the heading does not change when the form arrives.
 */
export const HEADING = { titleSize: "30px", subtitleSize: "15px" } as const;
/**
 * A full-width button with a border: Google, and "use another method".
 *
 * The border is marked !important. On the live site (2026-11-30) Clerk's own style for this button won over a plain
 * one: it came out with border-width 0, its edge drawn as a box-shadow at 7% black, which a person can hardly see.
 * The edge is the site's control border (3:1 on white), solid and 1px, whatever Clerk sets underneath.
 */
const BLOCK_BUTTON = {
  minHeight: "46px",
  border: `1px solid ${C.border} !important`,
  borderRadius: RADIUS,
  background: C.ground,
  boxShadow: "none !important",
  color: C.ink,
  fontSize: "15px",
  fontWeight: 600,
  "&:hover": { background: C.hover, borderColor: `${C.borderHover} !important` },
  // Clerk's own focus shadow is taken away above, so the ring must win too: keyboard focus always shows.
  "&:focus-visible": { outline: `${RING} !important`, outlineOffset: "2px !important", boxShadow: "none !important" },
} as const;

type FormAppearance = NonNullable<ComponentProps<typeof SignIn>["appearance"]>;
/**
 * Clerk's own names for the parts of its forms, in the version installed. `satisfies FormAppearance` alone lets a
 * misspelt or retired name through (the type is a union), and a style under a name Clerk does not know is silently
 * never applied; checking the names one by one makes that a type error. (On the local stand Clerk is replaced and
 * there are no names to check.)
 */
type ClerkElements = FormAppearance extends { elements?: infer E } ? NonNullable<E> : never;
type ElementName = ClerkElements extends infer U ? (U extends unknown ? keyof U : never) : never;
type KnownElements = Partial<Record<ElementName, object>>;

export const AUTH_FORM_APPEARANCE = {
  options: {
    elevation: "flush",
    logoPlacement: "none",
    socialButtonsPlacement: "top",
    socialButtonsVariant: "blockButton",
  },
  variables: {
    colorBackground: C.ground,
    colorForeground: C.ink,
    colorMutedForeground: C.muted,
    colorInput: C.ground,
    colorInputForeground: C.ink,
    colorDanger: C.danger,
    borderRadius: RADIUS,
  },
  captcha: { size: "flexible" },
  elements: {
    rootBox: { width: "100%" },
    cardBox: { width: "100%", maxWidth: "100%", border: "0", borderRadius: "0", boxShadow: "none", background: "transparent" },
    card: { border: "0", borderRadius: "0", boxShadow: "none", background: "transparent", padding: "0" },
    // The page's one heading, on every step and in every state: never hidden (see the note above).
    header: { alignItems: "flex-start", textAlign: "left" },
    headerTitle: { color: C.ink, fontSize: HEADING.titleSize, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1.1, textAlign: "left" },
    headerSubtitle: { color: C.muted, fontSize: HEADING.subtitleSize, lineHeight: 1.6, textAlign: "left" },
    // Only the two lines that lead to the other sign page; the page has its own link. Every other footer line stays.
    footerAction__signIn: { display: "none" },
    footerAction__signUp: { display: "none" },
    socialButtonsBlockButton: BLOCK_BUTTON,
    socialButtonsBlockButtonText: { fontSize: "15px", fontWeight: 600, color: C.ink },
    alternativeMethodsBlockButton: BLOCK_BUTTON,
    dividerLine: { background: C.hair },
    dividerText: { color: C.muted, fontSize: "13px" },
    formFieldLabel: { color: C.ink, fontSize: "14px", fontWeight: 600 },
    formFieldInput: {
      minHeight: "46px",
      border: `1px solid ${C.border}`,
      borderRadius: RADIUS,
      background: C.ground,
      boxShadow: "none",
      color: C.ink,
      fontSize: "16px",
      // Room for the button under the field when a phone scrolls the focused field above its keyboard.
      scrollMarginBottom: "8rem",
      "&:hover": { borderColor: C.borderHover, boxShadow: "none" },
      "&:focus": FOCUS,
      "&:focus-visible": FOCUS,
    },
    formFieldInputShowPasswordButton: { color: C.muted, "&:hover": { color: C.ink } },
    formFieldHintText: { color: C.muted, fontSize: "13px" },
    formFieldErrorText: { color: C.danger, fontSize: "13.5px", fontWeight: 600 },
    formButtonPrimary: {
      minHeight: "48px",
      border: `1px solid ${C.orange}`,
      borderRadius: RADIUS,
      background: C.orange,
      boxShadow: "none",
      color: C.onOrange,
      fontSize: "15px",
      fontWeight: 700,
      textTransform: "none",
      "&:hover": { background: C.orangeHover, borderColor: C.orangeHover },
      "&:focus-visible": { outline: `3px solid ${C.ink}`, outlineOffset: "2px", boxShadow: "none" },
    },
    otpCodeFieldInput: { border: `1px solid ${C.border}`, borderRadius: RADIUS, color: C.ink, fontSize: "18px", "&:focus": FOCUS, "&:focus-visible": FOCUS },
    identityPreview: { border: `1px solid ${C.hair}`, borderRadius: RADIUS, background: C.hover },
    identityPreviewText: { color: C.ink },
    // A message by its kind: a note in ink on grey, a warning in brown on soft amber, an error in dark red on soft red.
    alert: { border: `1px solid ${C.hair}`, borderRadius: RADIUS, background: C.hover, boxShadow: "none" },
    alertText: { color: C.ink, fontSize: "14px" },
    alert__warning: { borderColor: C.warningLine, background: C.warningSoft },
    alertText__warning: { color: C.warning },
    alert__danger: { borderColor: C.dangerLine, background: C.dangerSoft },
    alertText__danger: { color: C.danger, fontWeight: 600 },
  } satisfies KnownElements,
} satisfies FormAppearance;

/**
 * Which step of the form an address is: the first is the page's own address ("/sign-in", "/sign-in/"), anything
 * under it a later one ("/sign-in/factor-one" for a password or a code, "/sign-up/verify-email-address"). This is
 * true only because the forms are given routing="path" (components/app/auth-panel.tsx): with hash or virtual routing
 * Clerk's steps would all be at the page's own address. It decides nothing about Clerk's form, only what the page
 * shows around it (its note and steps, and which shapes stand in while the form loads).
 */
export function authStep(pathname: string | null, page: "/sign-in" | "/sign-up"): "start" | "later" {
  return (pathname ?? page).replace(/\/+$/, "") === page ? "start" : "later";
}

/** The elements styled above, by Clerk's own names: what to look for on the real form. */
export const AUTH_STYLED_ELEMENTS = Object.keys(AUTH_FORM_APPEARANCE.elements);
