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
 *   - On the first step the header (Clerk's title and subtitle) is not shown: the page has its own, and hiding only
 *     the two lines left an empty band at the top of the card. On the later steps (a password, a code sent by email)
 *     Clerk's header IS shown, set like the page's own heading, because it is what tells the person what to do there;
 *     the page then leaves its own heading out (components/app/auth-panel.tsx tells the steps apart by the address).
 *   - Clerk's own "Already have an account? Sign in" is not shown: the page's link under the form is the one, and it
 *     carries the place the visitor was going (lib/auth/return-to.ts).
 *   - Fields and buttons take the landing page's shapes: 9px corners, 46-48px high, 16px type in a field (a phone
 *     does not zoom into it), a border a person can see (3:1 on white), and a focus ring of ink with an orange halo.
 *   - "Continue with Google" comes first, as a full-width button with a border.
 *   - An error is dark red text on a soft red ground, not thin red on white.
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
  halo: "rgba(255, 106, 61, 0.35)",
  danger: "#a3271a",
  dangerSoft: "#fbe9e5",
  dangerLine: "#e2a195",
} as const;

const C = AUTH_COLORS;
const RADIUS = "9px";
/** The ring on a focused control: an ink edge and an orange halo, as on the landing page's own fields. */
const FOCUS = { borderColor: C.ink, boxShadow: `0 0 0 3px ${C.halo}`, outline: "none" } as const;
/** A full-width button with a border: Google, and "use another method". */
const BLOCK_BUTTON = {
  minHeight: "46px",
  border: `1px solid ${C.border}`,
  borderRadius: RADIUS,
  background: C.ground,
  boxShadow: "none",
  color: C.ink,
  fontSize: "15px",
  fontWeight: 600,
  "&:hover": { background: C.hover, borderColor: C.borderHover },
  "&:focus-visible": { outline: `3px solid ${C.link}`, outlineOffset: "2px", boxShadow: "none" },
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
  elements: {
    rootBox: { width: "100%" },
    cardBox: { width: "100%", maxWidth: "100%", border: "0", borderRadius: "0", boxShadow: "none", background: "transparent" },
    card: { border: "0", borderRadius: "0", boxShadow: "none", background: "transparent", padding: "0" },
    header: { display: "none" },
    footerAction: { display: "none" },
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
    otpCodeFieldInput: { border: `1px solid ${C.border}`, borderRadius: RADIUS, color: C.ink, fontSize: "18px", "&:focus": FOCUS },
    identityPreview: { border: `1px solid ${C.hair}`, borderRadius: RADIUS, background: C.hover },
    identityPreviewText: { color: C.ink },
    alert: { border: `1px solid ${C.dangerLine}`, borderRadius: RADIUS, background: C.dangerSoft, boxShadow: "none" },
    alertText: { color: C.danger, fontSize: "14px", fontWeight: 600 },
  } satisfies KnownElements,
} satisfies FormAppearance;

/**
 * The same form on a later step ("/sign-in/factor-one", "/sign-up/verify-email-address"): Clerk's header is shown,
 * set like the page's own heading (left, large, ink), because there it says what to do next.
 */
export const AUTH_STEP_APPEARANCE = {
  ...AUTH_FORM_APPEARANCE,
  elements: {
    ...AUTH_FORM_APPEARANCE.elements,
    header: { alignItems: "flex-start", textAlign: "left" },
    headerTitle: { color: C.ink, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.15, textAlign: "left" },
    headerSubtitle: { color: C.muted, fontSize: "15px", lineHeight: 1.5, textAlign: "left" },
  } satisfies KnownElements,
} satisfies FormAppearance;

/** Which of the two a page's address calls for: the first step is the page's own address, anything under it is a later step. */
export function authAppearance(step: "start" | "later") {
  return step === "start" ? AUTH_FORM_APPEARANCE : AUTH_STEP_APPEARANCE;
}

/** Is this address the first step of the sign-in or sign-up page ("/sign-in", "/sign-in/"), not a step under it? */
export function authStep(pathname: string | null, page: "/sign-in" | "/sign-up"): "start" | "later" {
  return (pathname ?? page).replace(/\/+$/, "") === page ? "start" : "later";
}

/** The elements styled above, by Clerk's own names: what to look for on the real form. */
export const AUTH_STYLED_ELEMENTS = [...new Set([...Object.keys(AUTH_FORM_APPEARANCE.elements), ...Object.keys(AUTH_STEP_APPEARANCE.elements)])];
