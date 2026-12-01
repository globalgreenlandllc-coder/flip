import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSquare, squareConfig } from "./square.ts";
import { Stripe, instantWays, keyLooksWrong, keyProblem, stripeConfig, stripeProblem, withoutKeys } from "./stripe.ts";

test("Stripe's settings: the mode from the key, the webhook secret, and nothing for a key that is not one", () => {
  assert.equal(stripeConfig({}), null);
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: "pk_test_abc" }), null);
  assert.equal(keyLooksWrong({ STRIPE_SECRET_KEY: "pk_test_abc" }), true);
  assert.equal(keyLooksWrong({}), false);
  // A restricted key is refused (the re-check of 2026-11-30), and Admin → Payments says what to use instead.
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: "rk_live_abc" }), null);
  assert.match(keyProblem({ STRIPE_SECRET_KEY: "rk_live_abc" }) ?? "", /^Set, but it is a restricted key \(rk_\)\. RenoFlip needs the standard secret key/);
  assert.match(keyProblem({ STRIPE_SECRET_KEY: "pk_live_abc" }) ?? "", /not a Stripe secret key/);
  assert.equal(keyProblem({ STRIPE_SECRET_KEY: "sk_live_abc" }), null);
  assert.deepEqual(stripeConfig({ STRIPE_SECRET_KEY: " sk_test_abc ", STRIPE_WEBHOOK_SECRET: " whsec_x " }), { key: "sk_test_abc", mode: "test", webhookSecret: "whsec_x", standIn: null, baseIgnored: false });
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: "sk_live_abc" })?.mode, "live");
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: "sk_live_abc" })?.webhookSecret, null);
});

test("the stand-in address is honoured only with a TEST key and only on this machine; otherwise ignored, and said to be", () => {
  const ok = stripeConfig({ STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_API_BASE: "http://127.0.0.1:3489" });
  assert.deepEqual([ok?.standIn, ok?.baseIgnored], [{ host: "127.0.0.1", port: 3489, protocol: "http" }, false]);
  assert.deepEqual(stripeConfig({ STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_API_BASE: "http://localhost:3489/" })?.standIn, { host: "localhost", port: 3489, protocol: "http" });
  // A live key is never sent anywhere but Stripe.
  const live = stripeConfig({ STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_API_BASE: "http://127.0.0.1:3489" });
  assert.deepEqual([live?.standIn, live?.baseIgnored], [null, true]);
  // Somebody else's server, in any spelling.
  for (const base of ["https://evil.example", "http://evil.example:3489", "http://127.0.0.1.evil.example:3489", "http://localhost.evil.example:80", "https://127.0.0.1:3489", "http://127.0.0.1", "http://[::1]:3489", "http://0.0.0.0:3489", "not an address", "http://user@evil.example:3489"]) {
    const c = stripeConfig({ STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_API_BASE: base });
    assert.deepEqual([c?.standIn, c?.baseIgnored], [null, true], base);
  }
});

test("what is said of a Stripe failure never carries a key", () => {
  assert.deepEqual(stripeProblem(new Error("boom sk_live_secret")), { status: null, code: null, message: "Stripe could not be asked." });
});

test("Square: the token is checked with one read-only call; sandbox or production as the project says; a stand-in only on this machine", async () => {
  assert.equal(squareConfig({}), null);
  assert.deepEqual(squareConfig({ SQUARE_ACCESS_TOKEN: " EAAAtoken " }), { token: "EAAAtoken", environment: "production", base: "https://connect.squareup.com", standIn: false, baseIgnored: false });
  assert.equal(squareConfig({ SQUARE_ACCESS_TOKEN: "t", SQUARE_ENVIRONMENT: "Sandbox" })?.base, "https://connect.squareupsandbox.com");
  // The stand-in: sandbox and this machine only.
  assert.deepEqual(squareConfig({ SQUARE_ACCESS_TOKEN: "t", SQUARE_ENVIRONMENT: "sandbox", SQUARE_API_BASE: "http://127.0.0.1:3490" }), { token: "t", environment: "sandbox", base: "http://127.0.0.1:3490", standIn: true, baseIgnored: false });
  for (const env of [{ SQUARE_API_BASE: "http://127.0.0.1:3490" }, { SQUARE_ENVIRONMENT: "sandbox", SQUARE_API_BASE: "https://evil.example" }, { SQUARE_ENVIRONMENT: "sandbox", SQUARE_API_BASE: "http://evil.example:3490" }]) {
    const c = squareConfig({ SQUARE_ACCESS_TOKEN: "t", ...env });
    assert.deepEqual([c?.standIn, c?.baseIgnored, c?.base.startsWith("https://connect.squareup")], [false, true, true]);
  }
  const config = squareConfig({ SQUARE_ACCESS_TOKEN: "tok_secret" })!;
  const asked: { url: string; auth: string | null; method: string }[] = [];
  const answer = (status: number, body: unknown) => (async (url: string | URL | Request, init?: RequestInit) => (asked.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), method: init?.method ?? "GET" }), new Response(JSON.stringify(body), { status }))) as typeof fetch;
  assert.deepEqual(await checkSquare(config, answer(200, { locations: [{ name: "Main", business_name: "Green Land LLC" }, { name: "Second" }] })), { ok: true, business: "Green Land LLC", locations: 2 });
  assert.deepEqual(asked, [{ url: "https://connect.squareup.com/v2/locations", auth: "Bearer tok_secret", method: "GET" }]);
  const refused = await checkSquare(config, answer(401, { errors: [{ code: "UNAUTHORIZED", detail: "This request could not be authorized." }] }));
  assert.equal(refused.ok, false);
  assert.match(!refused.ok ? refused.message : "", /^Square did not accept the access token \(production\)\. This request could not be authorized\.$/);
  assert.doesNotMatch(JSON.stringify(refused), /tok_secret/);
  assert.deepEqual(await checkSquare(config, (async () => Promise.reject(new Error("offline"))) as typeof fetch), { ok: false, message: "Square could not be reached." });
});

test("no part of a key is ever shown, not even the shortened form Stripe puts in its own messages", () => {
  const err = new Stripe.errors.StripePermissionError({ message: "The provided key 'rk_live_********************abCd' does not have the required permissions on account 'acct_1AbC'.", type: "invalid_request_error" });
  const said = stripeProblem(err);
  assert.doesNotMatch(said.message, /abCd|rk_live|\*{4}/);
  assert.match(said.message, /The provided key '\[key\]' does not have the required permissions/);
  assert.equal(withoutKeys("use sk_test_51Abc and whsec_x9 and pk_live_1 and ****wxyz"), "use [key] and [key] and [key] and [key]");
});

test("the ways to pay settle at once: no bank debit or transfer; the plan gets no pay-later", () => {
  const late = ["us_bank_account", "acss_debit", "sepa_debit", "bacs_debit", "au_becs_debit", "customer_balance", "boleto", "oxxo", "konbini", "multibanco", "pay_by_bank"];
  for (const kind of ["plan", "report"] as const) {
    const ways = instantWays(kind);
    assert.ok(ways.includes("card"), `${kind}: cards (and Apple Pay / Google Pay) always`);
    assert.ok(ways.includes("cashapp") && ways.includes("amazon_pay"), `${kind}: the US wallets`);
    assert.ok(!(ways as readonly string[]).includes("link"), `${kind}: no Link (its text code comes before the card form)`);
    for (const w of late) assert.ok(!(ways as readonly string[]).includes(w), `${kind}: ${w} settles later`);
  }
  assert.ok(instantWays("report").includes("klarna") && instantWays("report").includes("affirm"));
  assert.ok(!(instantWays("plan") as readonly string[]).includes("klarna") && !(instantWays("plan") as readonly string[]).includes("affirm"));
});
