// An outside machine client, per ADR-0304 and ADR-0303. It trades its id and secret for a token at the edge.
// Then it calls the API with the token and the contract date, as the server of a partner would.
import { execFileSync } from "node:child_process";
import { API_VERSION } from "@libs/api-version";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { API_HEADERS, BASE_URL, OPERATOR_STATE } from "../fixtures/env";
import { readJson } from "../fixtures/json";
import { requestThroughRateLimit } from "../fixtures/kratos";

// hydra-maester writes the id and the secret of the `e2e` client, which the local values register.
async function clientCredential(): Promise<{ id: string; secret: string }> {
  const out = execFileSync("kubectl", ["-n", "platform", "get", "secret", "api-client-e2e", "-o", "json"], {
    encoding: "utf8",
  });
  const { data } = await readJson<{ data: Record<string, string> }>({ json: () => Promise.resolve(JSON.parse(out)) });
  const decode = (key: string): string => Buffer.from(data[key] ?? "", "base64").toString("utf8");
  return { id: decode("CLIENT_ID"), secret: decode("CLIENT_SECRET") };
}

async function token(request: APIRequestContext): Promise<string> {
  const { id, secret } = await clientCredential();
  // The edge limits the token endpoint, and the suite shares one source address.
  const res = await requestThroughRateLimit(() =>
    request.post(`${BASE_URL}/oauth2/token`, {
      form: { grant_type: "client_credentials", scope: "api", audience: "api" },
      headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    }),
  );
  expect(res.status(), "the token endpoint answers a registered client").toBe(200);
  return (await readJson<{ access_token: string }>(res)).access_token;
}

test.describe("an external machine client", () => {
  test.use({ storageState: undefined });

  test("a call without Api-Version is a 400 problem", async ({ request }) => {
    const bearer = await token(request);
    const res = await request.get(`${BASE_URL}/api/products`, { headers: { Authorization: `Bearer ${bearer}` } });
    expect(res.status()).toBe(400);
    expect(res.headers()["content-type"]).toContain("application/problem+json");
    expect(await readJson<{ type: string }>(res)).toMatchObject({ type: "urn:problem-type:api:invalid_api_version" });
  });

  test("an unknown date is a 400 problem", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/products`, { headers: { "Api-Version": "1999-01-01" } });
    expect(res.status()).toBe(400);
  });

  test("the API echoes the date and varies on it", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/products`, { headers: API_HEADERS });
    expect(res.status()).toBe(200);
    expect(res.headers()["api-version"]).toBe(API_VERSION);
    expect(res.headers()["vary"]).toContain("Api-Version");
  });

  test("the product list pages with a cursor", { tag: ["@CAT-006", "@CAT-007", "@CAT-008"] }, async ({
    browser,
    request,
  }) => {
    type Page = { items: Array<{ id: string }>; next_cursor?: string };
    // A fresh cluster holds no product, so the test makes the two that it pages through.
    const ops = await browser.newContext({ ignoreHTTPSErrors: true, storageState: OPERATOR_STATE });
    try {
      for (const n of [1, 2]) {
        const created = await ops.request.post(`${BASE_URL}/api/products`, {
          headers: API_HEADERS,
          data: { name: `paging-e2e-${n}-${Date.now()}`, price: { amount: "1.00", currency: "EUR" } },
        });
        expect(created.status(), "the operator creates a product to page through").toBe(201);
      }
    } finally {
      await ops.close();
    }
    const first = await request.get(`${BASE_URL}/api/products?limit=1`, { headers: API_HEADERS });
    expect(first.status()).toBe(200);
    const one = await readJson<Page>(first);
    expect(one.items).toHaveLength(1);
    expect(one.next_cursor, "two products exist, so a page of one has a next").toBeTruthy();
    const second = await request.get(`${BASE_URL}/api/products?limit=1&cursor=${one.next_cursor ?? ""}`, {
      headers: API_HEADERS,
    });
    const two = await readJson<Page>(second);
    expect(two.items).toHaveLength(1);
    expect(two.items[0]?.id).not.toBe(one.items[0]?.id);
    const tooMany = await request.get(`${BASE_URL}/api/products?limit=101`, { headers: API_HEADERS });
    expect(tooMany.status()).toBe(400);
    expect(tooMany.headers()["content-type"]).toContain("application/problem+json");
  });

  test("the client orders for its org and reads its own order", async ({ browser, request }) => {
    const ops = await browser.newContext({ ignoreHTTPSErrors: true, storageState: OPERATOR_STATE });
    let productId = "";
    try {
      const created = await ops.request.post(`${BASE_URL}/api/products`, {
        headers: API_HEADERS,
        data: { name: `external-e2e-${Date.now()}`, price: { amount: "12.00", currency: "EUR" } },
      });
      expect(created.status(), "the operator creates a product to buy").toBe(201);
      productId = (await readJson<{ id: string }>(created)).id;
    } finally {
      await ops.close();
    }

    const auth = { ...API_HEADERS, Authorization: `Bearer ${await token(request)}` };
    // A checkout needs the org of the caller. The token hook puts it into the token, so a 202 proves it arrived.
    const res = await request.post(`${BASE_URL}/api/orders`, {
      headers: { ...auth, "Idempotency-Key": `external-e2e-${Date.now()}` },
      data: { product_id: productId, quantity: 1 },
    });
    expect(res.status(), "the client checks out as its org").toBe(202);
    const orderId = (await readJson<{ run_id: string }>(res)).run_id;

    // The workflow writes the order after the 202, so the read retries. The retry is the assertion, not a sleep.
    await expect(async () => {
      const order = await request.get(`${BASE_URL}/api/orders/${orderId}`, { headers: auth });
      expect(order.status(), "the client reads the order that it placed").toBe(200);
    }).toPass({ timeout: 60_000 });
  });
});
