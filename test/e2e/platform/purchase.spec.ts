// The full purchase scenario, end to end through the real UIs, per ADR-0601.
import { expect, test } from "@playwright/test";
import { API_HEADERS, BASE_URL, NO_SESSION, OPERATOR_STATE, opsURL } from "../fixtures/env";
import { portForward } from "../fixtures/kube";
import { register, passwordLogin } from "../fixtures/kratos";
import { tempoSearchByOrderId, TEMPO_PORT, tempoTraceServices } from "../fixtures/observability";
import { readJson } from "../fixtures/json";

const KRATOS_ADMIN = "http://127.0.0.1:4434";
// Self-service registration enforces the password policy: at least 12 characters, not breached, and not similar to the address.
// The registration spec uses the same shape.
const SHOPPER_EMAIL = `shopper-${Date.now()}@e2e.localtest.me`;
const SHOPPER_PASSWORD = "Meadow-Cipher-Walnut-42!";
const PRODUCT_NAME = `e2e-purchase-${Date.now()}`;

test.describe("full purchase scenario", () => {
  const CATALOG_PORT = 18091;
  const ORDERS_PORT = 18092;
  let stopCatalog: (() => void) | undefined;
  let stopOrders: (() => void) | undefined;
  let stopTempo: (() => void) | undefined;
  let productId = "";

  test.beforeAll(async () => {
    ({ stop: stopCatalog } = await portForward("catalog-server", CATALOG_PORT, 80));
    ({ stop: stopOrders } = await portForward("orders-server", ORDERS_PORT, 80));
    ({ stop: stopTempo } = await portForward("tempo", TEMPO_PORT, 3200));
  });

  test.afterAll(async () => {
    // Delete the product with an operator write, and the shopper identity through Kratos admin, so the next run starts clean.
    // Orders have no delete endpoint. A stale confirmed row does no harm.
    try {
      if (productId) {
        await fetch(`http://127.0.0.1:${CATALOG_PORT}/products/${productId}`, {
          method: "DELETE",
          headers: { ...API_HEADERS, "x-user-id": "admin-console" },
        });
      }
    } catch {
      // best-effort cleanup
    }
    stopCatalog?.();
    stopOrders?.();
    stopTempo?.();

    const pf = await portForward("ory-kratos-admin", 4434, 80);
    try {
      const res = await fetch(
        `${KRATOS_ADMIN}/admin/identities?credentials_identifier=${encodeURIComponent(SHOPPER_EMAIL)}`,
      );
      if (res.ok) {
        const list = await readJson<Array<{ id: string; traits?: { email?: string } }>>(res);
        const hit = list.find((i) => i.traits?.email === SHOPPER_EMAIL);
        if (hit) {
          await fetch(`${KRATOS_ADMIN}/admin/identities/${hit.id}`, { method: "DELETE" });
        }
      }
    } finally {
      pf.stop();
    }
  });

  // @smoke because step 2 is @smoke, and step 2 gets `productId` through the closure. `test:smoke` selects by --grep, which filters per test and does not follow that dependency.
  test.describe("operator adds a product", () => {
    test.use({ storageState: OPERATOR_STATE });

    test("through the admin console add-product page @smoke", { tag: ["@PUR-001", "@CAT-003"] }, async ({ page }) => {
      await page.goto(`${opsURL("admin")}/products_new`);
      await page.getByLabel(/^name$/i).fill(PRODUCT_NAME);
      // Two fields, not one: a price is an amount AND a currency, per ADR-0300.
      // The admin generator renders the shared Money component as the pair.
      await page.getByLabel(/^price$/i).fill("42.00");
      await page.getByLabel(/^currency$/i).fill("EUR");
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expect(page).toHaveURL(/\/products$/, { timeout: 20_000 });
      await expect(page.getByText(PRODUCT_NAME)).toBeVisible({ timeout: 30_000 });

      // Find the new product's id from catalog, because the checkout form takes a UUID.
      const res = await fetch(`http://127.0.0.1:${CATALOG_PORT}/products`, { headers: API_HEADERS });
      // The product is the newest, so it is on the first page, per ADR-0303.
      const { items: products } = await readJson<{ items: Array<{ id: string; name: string }> }>(res);
      productId = products.find((p) => p.name === PRODUCT_NAME)?.id ?? "";
      expect(productId, "created product resolvable in catalog").toBeTruthy();
    });
  });

  // Steps 2 to 4: a new shopper registers, logs in, and buys, and the purchase is observable.
  // The test uses a new, isolated context with no operator storageState, because the shopper is a different human in a different app.
  test("shopper registers, checks out, and the order is traced end to end @smoke", { tag: ["@PUR-002", "@PUR-003"] }, async ({
    browser,
  }) => {
    // The config's 60s default is a budget per step, and the waits in this test are longer: the saga has 60s to settle, and Tempo has 90s to make the trace searchable.
    test.setTimeout(240_000);
    expect(productId, "product from step 1").toBeTruthy();
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, storageState: NO_SESSION });
    try {
      const page = await ctx.newPage();

      // Register, then log in. Registration leaves no session by design.
      await register(page, SHOPPER_EMAIL, SHOPPER_PASSWORD);
      await passwordLogin(page, SHOPPER_EMAIL, SHOPPER_PASSWORD);

      // A signed-in server component reads the API through the edge, per ADR-0304. The frontend pod must trust the edge's CA.
      await page.goto(`${BASE_URL}/panel/products`);
      await expect(page.getByText(PRODUCT_NAME)).toBeVisible({ timeout: 30_000 });
      // A new locale makes the proxy set its cookie, and Next then re-encodes the cookie header of the render. The page must
      // still find the session. Back to `en` after, because the checkout below finds its button by the English name.
      for (const locale of ["de", "en"]) {
        await page.goto(`${BASE_URL}/${locale}/panel/products`);
        await expect(page.getByText(PRODUCT_NAME)).toBeVisible({ timeout: 30_000 });
      }

      // Buy the product on the storefront checkout.
      await page.goto(`${BASE_URL}/panel/checkout`);
      await page.locator('input[name="product_id"]').fill(productId);
      await page.getByRole("button", { name: "Buy" }).click();

      // The status badge settles on the terminal order status. `confirmed` means that the saga reached payment and came back,
      // so the catalog lookup and the charge both succeeded.
      await expect(page.getByText("confirmed", { exact: true })).toBeVisible({ timeout: 60_000 });
    } finally {
      await ctx.close();
    }

    // Only an operator can list every order, per ADR-0304. So this uses the console's service identity, the same way as the console. The call is port-forwarded, so the edge never strips the header.
    const ordersRes = await fetch(`http://127.0.0.1:${ORDERS_PORT}/orders`, {
      headers: { ...API_HEADERS, "x-user-id": "admin-console" },
    });
    // The list is newest first, so the order of this run is on the first page, per ADR-0303.
    const { items: orders } = await readJson<{ items: Array<{ id: string; product_id: string; status: string }> }>(
      ordersRes,
    );
    const last = orders.find((o) => o.product_id === productId);
    if (last === undefined) {
      throw new Error("checkout created no order for this product");
    }
    const orderId = last.id;

    let services: string[] = [];
    await expect
      .poll(
        async () => {
          const traceId = await tempoSearchByOrderId(orderId);
          if (!traceId) {
            return false;
          }
          services = await tempoTraceServices(traceId);
          return ["orders", "catalog", "payment"].every((s) => services.includes(s));
        },
        { timeout: 90_000, intervals: [2000, 3000, 5000] },
      )
      .toBe(true);
    expect(services).toEqual(expect.arrayContaining(["orders", "catalog", "payment"]));
  });
});
