import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { priceFor, type CheckoutDeps } from "./checkout.ts";
import { MemoryBillingStore } from "./store.ts";
import { missing, stripeConfig, stripeGateway } from "./stripe.ts";

/**
 * A Stripe stand-in on this machine (the address STRIPE_API_BASE allows only with a test key, lib/billing/stripe.ts): it
 * answers the product and price calls the way Stripe does, and keeps what it was asked, so the real gateway's calls
 * are what is checked here.
 */
async function standIn() {
  const asked: { method: string; path: string; form: URLSearchParams }[] = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const form = new URLSearchParams(body);
      asked.push({ method: req.method ?? "", path: req.url ?? "", form });
      const send = (x: unknown) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(x));
      };
      const product = req.url?.match(/^\/v1\/products\/([^/?]+)$/);
      if (req.method === "POST" && req.url === "/v1/products") return send({ id: `prod_new_${++n}`, object: "product", name: form.get("name") });
      if (req.method === "POST" && product) return send({ id: product[1], object: "product", name: form.get("name") });
      if (req.method === "POST" && req.url === "/v1/prices") return send({ id: `price_${++n}`, object: "price", product: form.get("product"), unit_amount: Number(form.get("unit_amount")) });
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { type: "invalid_request_error", message: "Not in the stand-in" } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return { asked, base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test("a single analysis' new price on the product kept from before renames it first: Checkout says 'RenoFlip single listing analysis' (2026-12-01, test mode only)", async () => {
  const stripe = await standIn();
  try {
    const config = stripeConfig({ STRIPE_SECRET_KEY: "sk_test_stand_not_a_real_key", STRIPE_API_BASE: stripe.base });
    assert.ok(config && config.mode === "test" && config.standIn, "the stand-in is honoured only with a test key on this machine");
    const store = new MemoryBillingStore();
    // The $9 single report sold before, on its old product.
    await store.savePrice({ mode: "test", kind: "report", amountCents: 900, stripeProductId: "prod_old_report", stripePriceId: "price_old_900" });
    const deps: CheckoutDeps = { store, gateway: stripeGateway(config), mode: "test", missing };
    const price = await priceFor(deps, "report", 1200);
    const calls = stripe.asked.map((a) => `${a.method} ${a.path}`);
    assert.deepEqual(calls, ["POST /v1/products/prod_old_report", "POST /v1/prices"]);
    assert.equal(stripe.asked[0].form.get("name"), "RenoFlip single listing analysis");
    assert.equal(stripe.asked[1].form.get("product"), "prod_old_report");
    assert.equal(stripe.asked[1].form.get("unit_amount"), "1200");
    assert.equal((await store.priceFor("test", "report", 1200))?.stripePriceId, price);
    // The price in force already exists: nothing is asked of Stripe at all.
    stripe.asked.length = 0;
    assert.equal(await priceFor(deps, "report", 1200), price);
    assert.deepEqual(stripe.asked, []);
  } finally {
    await stripe.close();
  }
});

test("with no product yet, one is made with the new name; the plan keeps its own", async () => {
  const stripe = await standIn();
  try {
    const config = stripeConfig({ STRIPE_SECRET_KEY: "sk_test_stand_not_a_real_key", STRIPE_API_BASE: stripe.base })!;
    const deps: CheckoutDeps = { store: new MemoryBillingStore(), gateway: stripeGateway(config), mode: "test", missing };
    await priceFor(deps, "report", 1200);
    await priceFor(deps, "plan", 7900);
    const made = stripe.asked.filter((a) => a.path === "/v1/products").map((a) => a.form.get("name"));
    assert.deepEqual(made, ["RenoFlip single listing analysis", "RenoFlip monthly plan"]);
    // Nothing was renamed: there was nothing from before.
    assert.equal(stripe.asked.filter((a) => /^\/v1\/products\/./.test(a.path)).length, 0);
  } finally {
    await stripe.close();
  }
});

test("a live key is never pointed at a stand-in", () => {
  const config = stripeConfig({ STRIPE_SECRET_KEY: "sk_live_not_a_real_key", STRIPE_API_BASE: "http://127.0.0.1:4423" });
  assert.equal(config?.standIn, null);
  assert.equal(config?.baseIgnored, true);
});
