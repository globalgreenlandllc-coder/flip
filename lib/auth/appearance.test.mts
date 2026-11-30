import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTH_COLORS, AUTH_FORM_APPEARANCE, AUTH_STYLED_ELEMENTS, HEADING, authStep } from "./appearance.ts";

/** WCAG 2 contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const px = (v: unknown) => Number(String(v).replace(" !important", "").replace("px", ""));
type Style = Record<string, unknown>;
type Styles = Record<string, Style>;
const el = AUTH_FORM_APPEARANCE.elements as Styles;
/** The colour of a "3px solid #rrggbb" outline. */
const ringColour = (style: Style) => String(style.outline).match(/^3px solid (#[0-9a-f]{6})( !important)?$/i)?.[1] ?? "";
const HIDDEN = (style: Style | undefined) => !!style && (style.display === "none" || style.visibility === "hidden" || style.opacity === 0 || style.height === 0 || style.height === "0");

test("it is plain data: every element is a style object, never a class Clerk's own styles would beat", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(AUTH_FORM_APPEARANCE)), AUTH_FORM_APPEARANCE);
  for (const [name, style] of Object.entries(el)) assert.equal(typeof style, "object", name);
});

test("the form sits flat on the page: no card shadow, border or padding, Google first, a CAPTCHA that fits", () => {
  assert.equal(AUTH_FORM_APPEARANCE.options.elevation, "flush");
  assert.equal(AUTH_FORM_APPEARANCE.options.logoPlacement, "none");
  assert.equal(AUTH_FORM_APPEARANCE.options.socialButtonsPlacement, "top");
  assert.equal(AUTH_FORM_APPEARANCE.options.socialButtonsVariant, "blockButton");
  for (const part of ["cardBox", "card"]) {
    assert.equal(el[part].boxShadow, "none", part);
    assert.equal(el[part].border, "0", part);
  }
  assert.equal(el.card.padding, "0");
  assert.match(String(el.socialButtonsBlockButton.border), /^1px solid #/);
  // The live check of 2026-11-30: Clerk's own style won, border-width 0 and a 7% shadow. The edge is the control
  // border, 3:1 on white, and is marked to win over what Clerk sets underneath; so is the shadow's removal.
  for (const part of ["socialButtonsBlockButton", "alternativeMethodsBlockButton"]) {
    const style = el[part] as Record<string, unknown>;
    assert.equal(style.border, `1px solid ${AUTH_COLORS.border} !important`, part);
    assert.equal(style.boxShadow, "none !important", part);
    assert.equal((style["&:hover"] as Record<string, unknown>).borderColor, `${AUTH_COLORS.borderHover} !important`, part);
    // Its focus ring wins over Clerk's as its border does: with Clerk's focus shadow gone, the ring is what shows focus.
    assert.match(String((style["&:focus-visible"] as Record<string, unknown>).outline), /^3px solid #[0-9a-f]{6} !important$/i, part);
  }
  assert.ok(contrast(AUTH_COLORS.border, "#ffffff") >= 3, `the button's edge: ${contrast(AUTH_COLORS.border, "#ffffff").toFixed(2)}`);
  // On a 320px phone a fixed-width CAPTCHA is wider than the form: it takes the form's width.
  assert.equal(AUTH_FORM_APPEARANCE.captcha.size, "flexible");
});

test("only Clerk's two links to the other sign page are taken out of its footer; the other five stay", () => {
  // The page has its own link to the other page, so these two would double it.
  assert.equal(el.footerAction__signIn.display, "none");
  assert.equal(el.footerAction__signUp.display, "none");
  // A bare `footerAction` styles every kind at once: "Use another method" and "Get help" on the code step would go
  // with it (the review of 2026-11-30). It is not styled at all.
  assert.equal(el.footerAction, undefined);
  // The other five kinds Clerk has (node_modules/@clerk/shared: CardActionId) are not hidden, here or by a wider key.
  for (const kind of ["havingTrouble", "alternativeMethods", "usePasskey", "waitlist", "signOut"]) assert.equal(HIDDEN(el[`footerAction__${kind}`]), false, kind);
  const hidden = Object.entries(el).filter(([, style]) => HIDDEN(style)).map(([name]) => name).sort();
  assert.deepEqual(hidden, ["footerAction__signIn", "footerAction__signUp"]);
});

test("Clerk's header is never hidden: it is the page's one heading, on every step and in every state", () => {
  // Hiding it by the page's address blanked the sign-up page when sign-ups are restricted or on a waitlist: that
  // message lives in the header. It is shown always, set like a page heading.
  for (const part of ["header", "headerTitle", "headerSubtitle"]) assert.equal(HIDDEN(el[part]), false, part);
  assert.equal(el.headerTitle.textAlign, "left");
  assert.equal(el.headerTitle.fontSize, HEADING.titleSize);
  assert.equal(el.headerSubtitle.fontSize, HEADING.subtitleSize);
  assert.ok(px(HEADING.titleSize) >= 26);
  assert.ok(contrast(String(el.headerTitle.color), AUTH_COLORS.ground) >= 4.5 && contrast(String(el.headerSubtitle.color), AUTH_COLORS.ground) >= 4.5);
});

test("the first step is the page's own address; anything under it is a later step", () => {
  for (const p of ["/sign-in", "/sign-in/", null]) assert.equal(authStep(p, "/sign-in"), "start", String(p));
  for (const p of ["/sign-in/factor-one", "/sign-in/factor-two", "/sign-in/reset-password", "/sign-in/sso-callback", "/sign-up", "/sign-in-other"]) assert.equal(authStep(p, "/sign-in"), "later", p);
  assert.equal(authStep("/sign-up", "/sign-up"), "start");
  assert.equal(authStep("/sign-up/verify-email-address", "/sign-up"), "later");
});

test("Clerk's badge and the development-mode strip are not hidden", () => {
  assert.equal("unsafe_disableDevelopmentModeWarnings" in AUTH_FORM_APPEARANCE.options, false);
  // The footer keeps Clerk's own look: nothing of it is styled but the two links named above.
  for (const name of Object.keys(el)) assert.doesNotMatch(name, /^footer(?!Action__sign(In|Up)$)|^logo|badge/i, name);
});

test("colours a person can read: text 4.5:1, a control's edge 3:1", () => {
  const C = AUTH_COLORS;
  for (const [what, fg, bg] of [
    ["text", C.ink, C.ground],
    ["quiet text", C.muted, C.ground],
    ["link", C.link, C.ground],
    ["the button's letters", C.onOrange, C.orange],
    ["the button's letters, hovered", C.onOrange, C.orangeHover],
    ["an error under a field", C.danger, C.ground],
    ["an error in its box", C.danger, C.dangerSoft],
    ["a warning in its box", C.warning, C.warningSoft],
    ["a note in its box", C.ink, C.hover],
    ["a hovered secondary button", C.ink, C.hover],
  ] as const) {
    assert.ok(contrast(fg, bg) >= 4.5, `${what}: ${contrast(fg, bg).toFixed(2)}`);
  }
  assert.ok(contrast(C.border, C.ground) >= 3, `a field's edge: ${contrast(C.border, C.ground).toFixed(2)}`);
  // The colours in use are the ones checked.
  assert.match(String(el.formFieldInput.border), new RegExp(C.border));
  assert.equal(el.formFieldErrorText.color, C.danger);
  assert.equal(el.formButtonPrimary.color, C.onOrange);
  assert.equal(el.formButtonPrimary.background, C.orange);
});

test("focus is a solid ring a person can see, on fields and buttons alike: 3px, 3:1 against the page", () => {
  const rings: [string, Style][] = [
    ["a field", el.formFieldInput["&:focus"] as Style],
    ["a field, by keyboard", el.formFieldInput["&:focus-visible"] as Style],
    ["a code box", el.otpCodeFieldInput["&:focus"] as Style],
    ["the Google button", el.socialButtonsBlockButton["&:focus-visible"] as Style],
    ["another method", el.alternativeMethodsBlockButton["&:focus-visible"] as Style],
    ["the orange button", el.formButtonPrimary["&:focus-visible"] as Style],
  ];
  for (const [what, ring] of rings) {
    assert.ok(ring, what);
    // A solid line, not "outline: none" with a soft halo (the halo alone was 1.45:1).
    // (" !important" where the ring must win over Clerk's own style, as on the bordered buttons.)
    assert.match(String(ring.outline), /^3px solid #[0-9a-f]{6}( !important)?$/i, what);
    assert.ok(contrast(ringColour(ring), AUTH_COLORS.ground) >= 3, `${what}: ${contrast(ringColour(ring), AUTH_COLORS.ground).toFixed(2)}`);
    assert.ok(px(ring.outlineOffset) >= 2, what);
  }
  // Round the orange button the ring also has to be told from the button itself.
  assert.ok(contrast(ringColour(el.formButtonPrimary["&:focus-visible"] as Style), AUTH_COLORS.orange) >= 3);
});

test("a message is coloured by its kind: only an error is red", () => {
  const C = AUTH_COLORS;
  assert.equal(el.alert__danger.background, C.dangerSoft);
  assert.equal(el.alertText__danger.color, C.danger);
  assert.equal(el.alert__warning.background, C.warningSoft);
  assert.equal(el.alertText__warning.color, C.warning);
  // Every other message (a note) is calm: ink on grey, not the error's colours.
  assert.equal(el.alert.background, C.hover);
  assert.equal(el.alertText.color, C.ink);
  assert.notEqual(el.alert.background, C.dangerSoft);
});

test("fields and buttons a thumb can use: 44px and up, and 16px type so a phone does not zoom into a field", () => {
  for (const part of ["formFieldInput", "formButtonPrimary", "socialButtonsBlockButton", "alternativeMethodsBlockButton"]) assert.ok(px(el[part].minHeight) >= 44, part);
  assert.ok(px(el.formFieldInput.fontSize) >= 16);
  // A focused field leaves room under it for the button when a phone scrolls it above the keyboard.
  assert.ok(String(el.formFieldInput.scrollMarginBottom).endsWith("rem"));
});

test("the list of styled elements, for checking the real form", () => {
  for (const name of ["cardBox", "card", "header", "headerTitle", "headerSubtitle", "footerAction__signIn", "footerAction__signUp", "socialButtonsBlockButton", "formFieldInput", "formButtonPrimary", "formFieldErrorText", "alert", "alert__danger"]) assert.ok(AUTH_STYLED_ELEMENTS.includes(name), name);
  assert.equal(new Set(AUTH_STYLED_ELEMENTS).size, AUTH_STYLED_ELEMENTS.length);
});
