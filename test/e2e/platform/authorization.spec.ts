// Who can read an order, per ADR-0003 and ADR-0304. An identifier that nobody can guess is not an access control.
import { expect, test, type BrowserContext, type Browser } from "@playwright/test";
import { API_HEADERS, BASE_URL, NO_SESSION, OPERATOR_STATE } from "../fixtures/env";
import { passwordLogin, register } from "../fixtures/kratos";
import { portForward } from "../fixtures/kube";
import { readJson } from "../fixtures/json";

const KRATOS_ADMIN = "http://127.0.0.1:4434";

// Unique for each run, because Kratos enforces address uniqueness globally.
const stamp = Date.now();
const BUYER = { email: `buyer-a-${stamp}@e2e.localtest.me`, password: "Harbour-Sable-Quince-71!" };
const OTHER = { email: `buyer-b-${stamp}@e2e.localtest.me`, password: "Lantern-Pumice-Drift-83!" };

// A signed-in browser context. `storageState: NO_SESSION` is required. Without it, a new context inherits the project's stored operator or user state,
// and Kratos sends an authenticated visitor away from the registration flow.
async function signedIn(browser: Browser, who: { email: string; password: string }) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, storageState: NO_SESSION });
  const page = await ctx.newPage();
  await register(page, who.email, who.password);
  await passwordLogin(page, who.email, who.password);
  await page.close();
  return ctx;
}

// Only an operator can create a product, per ADR-0304. So this needs the stored operator session, not a buyer's session. The price is a Money object, not minor units, per ADR-0300.
async function createProduct(browser: Browser): Promise<string> {
  const ops = await browser.newContext({ ignoreHTTPSErrors: true, storageState: OPERATOR_STATE });
  try {
    const res = await ops.request.post(`${BASE_URL}/api/products`, {
      headers: API_HEADERS,
      data: { name: `authz-e2e-${stamp}`, price: { amount: "42.00", currency: "EUR" } },
    });
    expect(res.status(), "the operator can create a product to buy").toBe(201);
    return (await readJson<{ id: string }>(res)).id;
  } finally {
    await ops.close();
  }
}

// It retries because the org is eventually consistent, per ADR-0304. Registration only enqueues RegisterUser, and an order belongs to the org that the buyer acts through.
// The retry is the assertion, not a sleep.
async function checkout(ctx: BrowserContext, productId: string): Promise<string> {
  let orderId = "";
  await expect(async () => {
    const res = await ctx.request.post(`${BASE_URL}/api/orders`, {
      data: { product_id: productId, quantity: 1 },
      // Required: a checkout is idempotent on this key, per ADR-0003. One key per attempt,
      // so the retry loop below places one order and does not replay the first.
      headers: { ...API_HEADERS, "Idempotency-Key": `authz-e2e-${Date.now()}-${Math.random()}` },
    });
    expect(res.status(), "checkout accepted once the buyer's org exists").toBe(202);
    orderId = (await readJson<{ run_id: string }>(res)).run_id;
  }).toPass({ timeout: 60_000 });
  return orderId;
}

test.describe("order read authorization", () => {
  // Signed in as nobody: each test creates these contexts from a clean state.
  test.use({ storageState: undefined });

  let buyer: BrowserContext;
  let other: BrowserContext;
  let anonymous: BrowserContext;
  let orderId = "";
  let productId = "";

  test.beforeAll(async ({ browser }) => {
    anonymous = await browser.newContext({ ignoreHTTPSErrors: true, storageState: NO_SESSION });

    // This spec buys its own product. A new cluster has an empty catalog. A dependency on another fixture fails the first run after a bring-up, then passes on every later run.
    productId = await createProduct(browser);

    buyer = await signedIn(browser, BUYER);
    other = await signedIn(browser, OTHER);

    orderId = await checkout(buyer, productId);
    expect(orderId, "checkout returned an order id").toMatch(/^order_[0-7][0-9abcdefghjkmnpqrstvwxyz]{25}$/);
  });

  test.afterAll(async ({ browser }) => {
    // beforeAll may fail before it sets each context.
    // oxlint-disable-next-line typescript/no-unnecessary-condition
    await Promise.all([buyer?.close(), other?.close(), anonymous?.close()]);

    // The product is deleted too, for the same reason as the identities: another spec can later count a fixture that stays behind.
    if (productId) {
      const ops = await browser.newContext({ ignoreHTTPSErrors: true, storageState: OPERATOR_STATE });
      try {
        await ops.request.delete(`${BASE_URL}/api/products/${productId}`, { headers: API_HEADERS });
      } finally {
        await ops.close();
      }
    }

    // Delete both buyers. The identity changelist shows pages on the client, so old test identities push the seeded pair off the first page, and admin.spec fails.
    const pf = await portForward("ory-kratos-admin", 4434, 80);
    try {
      for (const who of [BUYER, OTHER]) {
        const res = await fetch(
          `${KRATOS_ADMIN}/admin/identities?credentials_identifier=${encodeURIComponent(who.email)}`,
        );
        if (!res.ok) {
          continue;
        }
        const list = await readJson<Array<{ id: string; traits?: { email?: string } }>>(res);
        const hit = list.find((i) => i.traits?.email === who.email);
        if (hit) {
          await fetch(`${KRATOS_ADMIN}/admin/identities/${hit.id}`, { method: "DELETE" });
        }
      }
    } finally {
      pf.stop();
    }
  });

  // The saga's first activity writes the row, so it appears just after the 202 and not with it.
  test("its own buyer reads it", { tag: ["@ORD-011"] }, async () => {
    await expect(async () => {
      const res = await buyer.request.get(`${BASE_URL}/api/orders/${orderId}`, { headers: API_HEADERS });
      expect(res.status()).toBe(200);
      expect((await readJson<{ id: string }>(res)).id).toBe(orderId);
    }).toPass({ timeout: 60_000 });
  });

  test("another signed-in buyer holding the identifier is refused", { tag: ["@ORD-010"] }, async () => {
    const res = await other.request.get(`${BASE_URL}/api/orders/${orderId}`, { headers: API_HEADERS });
    expect(res.status(), "an order id is not a capability").toBe(403);
  });

  test("a caller with no session is refused", { tag: ["@ORD-009"] }, async () => {
    const res = await anonymous.request.get(`${BASE_URL}/api/orders/${orderId}`, { headers: API_HEADERS });
    expect(res.status()).toBe(401);
  });

  // The back-office collections are for operators only, and a product user is not an operator.
  test("a buyer cannot list every order", { tag: ["@ORD-014"] }, async () => {
    const res = await buyer.request.get(`${BASE_URL}/api/orders`, { headers: API_HEADERS });
    expect(res.status()).toBe(403);
  });
});
