import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTH_COLORS, AUTH_FORM_APPEARANCE, AUTH_STEP_APPEARANCE, AUTH_STYLED_ELEMENTS, authAppearance, authStep } from "./appearance.ts";

/** WCAG 2 contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const px = (v: unknown) => Number(String(v).replace("px", ""));
type Styles = Record<string, Record<string, unknown>>;
const start = AUTH_FORM_APPEARANCE.elements as Styles;
const later = AUTH_STEP_APPEARANCE.elements as Styles;

test("it is plain data: every element is a style object, never a class Clerk's own styles would beat", () => {
  for (const a of [AUTH_FORM_APPEARANCE, AUTH_STEP_APPEARANCE]) {
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
    for (const [name, style] of Object.entries(a.elements)) assert.equal(typeof style, "object", name);
  }
});

test("the form sits flat on the page: no card shadow, border or padding, Google first", () => {
  assert.equal(AUTH_FORM_APPEARANCE.options.elevation, "flush");
  assert.equal(AUTH_FORM_APPEARANCE.options.logoPlacement, "none");
  assert.equal(AUTH_FORM_APPEARANCE.options.socialButtonsPlacement, "top");
  assert.equal(AUTH_FORM_APPEARANCE.options.socialButtonsVariant, "blockButton");
  for (const part of ["cardBox", "card"]) {
    assert.equal(start[part].boxShadow, "none", part);
    assert.equal(start[part].border, "0", part);
  }
  assert.equal(start.card.padding, "0");
  assert.match(String(start.socialButtonsBlockButton.border), /^1px solid #/);
});

test("one link to the other sign page: Clerk's own is not shown, on any step", () => {
  assert.equal(start.footerAction.display, "none");
  assert.equal(later.footerAction.display, "none");
});

test("no empty band on the first step, and Clerk's heading on the later ones", () => {
  // The whole header goes on the first step (the page has its own heading), not only its two lines.
  assert.equal(start.header.display, "none");
  assert.equal(start.headerTitle, undefined);
  // A later step (a password, a code): Clerk's heading says what to do, so it shows, set like the page's own.
  assert.notEqual(later.header.display, "none");
  assert.equal(later.headerTitle.textAlign, "left");
  assert.ok(px(later.headerTitle.fontSize) >= 24);
  assert.equal(authAppearance("start"), AUTH_FORM_APPEARANCE);
  assert.equal(authAppearance("later"), AUTH_STEP_APPEARANCE);
});

test("the first step is the page's own address; anything under it is a later step", () => {
  for (const p of ["/sign-in", "/sign-in/", null]) assert.equal(authStep(p, "/sign-in"), "start", String(p));
  for (const p of ["/sign-in/factor-one", "/sign-in/factor-two", "/sign-in/reset-password", "/sign-in/sso-callback", "/sign-up", "/sign-in-other"]) assert.equal(authStep(p, "/sign-in"), "later", p);
  assert.equal(authStep("/sign-up", "/sign-up"), "start");
  assert.equal(authStep("/sign-up/verify-email-address", "/sign-up"), "later");
});

test("Clerk's badge and the development-mode strip are not hidden", () => {
  for (const a of [AUTH_FORM_APPEARANCE, AUTH_STEP_APPEARANCE]) {
    assert.equal("unsafe_disableDevelopmentModeWarnings" in a.options, false);
    // The footer keeps Clerk's own look; only the "Already have an account?" line inside it is taken out.
    for (const name of Object.keys(a.elements)) assert.doesNotMatch(name, /^footer(?!Action$)|^logo|badge/i, name);
    for (const [name, style] of Object.entries(a.elements as Styles)) {
      if (name === "header" || name === "footerAction") continue;
      assert.notEqual(style.display, "none", name);
      assert.notEqual(style.visibility, "hidden", name);
      assert.notEqual(style.opacity, 0, name);
    }
  }
});

test("colours a person can read: text 4.5:1, a control's edge and its focus ring 3:1", () => {
  const C = AUTH_COLORS;
  for (const [what, fg, bg] of [
    ["text", C.ink, C.ground],
    ["quiet text", C.muted, C.ground],
    ["link", C.link, C.ground],
    ["the button's letters", C.onOrange, C.orange],
    ["the button's letters, hovered", C.onOrange, C.orangeHover],
    ["an error", C.danger, C.ground],
    ["an error in its box", C.danger, C.dangerSoft],
    ["a hovered secondary button", C.ink, C.hover],
  ] as const) {
    assert.ok(contrast(fg, bg) >= 4.5, `${what}: ${contrast(fg, bg).toFixed(2)}`);
  }
  for (const [what, fg, bg] of [
    ["a field's edge", C.border, C.ground],
    ["the focused field's edge", C.ink, C.ground],
    ["the focus ring on a secondary button", C.link, C.ground],
    ["the focus ring round the orange button", C.ink, C.ground],
  ] as const) {
    assert.ok(contrast(fg, bg) >= 3, `${what}: ${contrast(fg, bg).toFixed(2)}`);
  }
  // The colours in use are the ones checked.
  assert.match(String(start.formFieldInput.border), new RegExp(C.border));
  assert.equal(start.formFieldErrorText.color, C.danger);
  assert.equal(start.formButtonPrimary.color, C.onOrange);
  assert.equal(start.formButtonPrimary.background, C.orange);
});

test("fields and buttons a thumb can use: 44px and up, and 16px type so a phone does not zoom into a field", () => {
  for (const part of ["formFieldInput", "formButtonPrimary", "socialButtonsBlockButton", "alternativeMethodsBlockButton"]) assert.ok(px(start[part].minHeight) >= 44, part);
  assert.ok(px(start.formFieldInput.fontSize) >= 16);
  // A focused field leaves room under it for the button when a phone scrolls it above the keyboard.
  assert.ok(String(start.formFieldInput.scrollMarginBottom).endsWith("rem"));
  // A focused field and both kinds of button show it.
  assert.ok((start.formFieldInput["&:focus"] as Record<string, unknown>).boxShadow);
  assert.match(String((start.formButtonPrimary["&:focus-visible"] as Record<string, unknown>).outline), /^3px solid/);
  assert.match(String((start.socialButtonsBlockButton["&:focus-visible"] as Record<string, unknown>).outline), /^3px solid/);
});

test("the list of styled elements, for checking the real form", () => {
  for (const name of ["cardBox", "card", "header", "footerAction", "socialButtonsBlockButton", "formFieldInput", "formButtonPrimary", "formFieldErrorText", "alert", "headerTitle", "headerSubtitle"]) assert.ok(AUTH_STYLED_ELEMENTS.includes(name), name);
  assert.equal(new Set(AUTH_STYLED_ELEMENTS).size, AUTH_STYLED_ELEMENTS.length);
});
