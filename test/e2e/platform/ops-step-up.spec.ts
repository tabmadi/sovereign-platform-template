// The way from a denied ops origin to a second factor, per ADR-0304.
import { expect, test } from "../fixtures/test";
import { LOGIN_URL, opsURL } from "../fixtures/env";
import { OPERATOR, USER } from "../fixtures/identities";
import { gotoFlow, passwordLogin, throughRateLimit } from "../fixtures/kratos";
import { portForward } from "../fixtures/kube";
import { readJson } from "../fixtures/json";

const KRATOS_ADMIN = "http://127.0.0.1:4434";
const GRAFANA = `${opsURL("grafana")}/`;
// An operator that the seed path would create: the operator claim, a password, and no second factor.
const FRESH = { email: `fresh-operator-${Date.now()}@e2e.localtest.me`, password: "Quarry-Thistle-Brine-47!" };
const TOTP = 'input[name="totp_code"]';

test.describe("ops step-up", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeAll(async () => {
    const pf = await portForward("ory-kratos-admin", 4434, 80);
    try {
      const res = await fetch(`${KRATOS_ADMIN}/admin/identities`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schema_id: "user_v1",
          state: "active",
          traits: { email: FRESH.email },
          metadata_public: { operator: true },
          credentials: { password: { config: { password: FRESH.password } } },
          verifiable_addresses: [{ value: FRESH.email, via: "email", verified: true, status: "completed" }],
        }),
      });
      expect(res.status).toBe(201);
    } finally {
      pf.stop();
    }
  });

  test.afterAll(async () => {
    const pf = await portForward("ory-kratos-admin", 4434, 80);
    try {
      const res = await fetch(
        `${KRATOS_ADMIN}/admin/identities?credentials_identifier=${encodeURIComponent(FRESH.email)}`,
      );
      const list = await readJson<Array<{ id: string }>>(res);
      for (const hit of list) {
        await fetch(`${KRATOS_ADMIN}/admin/identities/${hit.id}`, { method: "DELETE" });
      }
    } finally {
      pf.stop();
    }
  });

  // Each step below starts or posts an auth flow, and the edge limits auth routes per source IP.
  // An earlier spec can use up the window, so every step goes through the rate-limit retry, and a test may wait for the window.
  test.beforeEach(() => {
    test.setTimeout(180_000);
  });

  test("an operator with no second factor enrols one when the ops gate denies them", async ({ page }) => {
    await passwordLogin(page, FRESH.email, FRESH.password);
    await throughRateLimit(page, async () => {
      await page.goto(GRAFANA);
      await expect(page).toHaveURL(/\/auth\/settings\?flow=/, { timeout: 30_000 });
      await expect(page.locator("p.font-mono").first(), "the TOTP secret of the enrolment").toBeVisible();
    });
  });

  test("an operator with a second factor steps up when the ops gate denies them", async ({ page }) => {
    await throughRateLimit(page, async () => {
      await gotoFlow(page, LOGIN_URL, 'input[name="identifier"]');
      await page.fill('input[name="identifier"]', OPERATOR.email);
      await page.fill('input[name="password"]', OPERATOR.password);
      await page.click('button[name="method"][value="password"]');
      await expect(page.locator(TOTP)).toBeVisible();
    });
    await throughRateLimit(page, async () => {
      await page.goto(GRAFANA);
      await expect(page).toHaveURL(/\/auth\/login\?flow=/, { timeout: 30_000 });
      await expect(page.locator(TOTP)).toBeVisible();
    });
  });

  test("sign-in that starts at an ops origin returns to it", async ({ page }) => {
    await throughRateLimit(page, async () => {
      const back = page.waitForRequest((r) => r.isNavigationRequest() && r.url().startsWith(opsURL("grafana")), {
        timeout: 30_000,
      });
      // A failed step before the await leaves this promise without a reader, and the retry starts a new one.
      back.catch(() => undefined);
      await gotoFlow(page, `${LOGIN_URL}?return_to=${encodeURIComponent(GRAFANA)}`, 'input[name="identifier"]');
      await page.fill('input[name="identifier"]', USER.email);
      await page.fill('input[name="password"]', USER.password);
      await page.click('button[name="method"][value="password"]');
      await back;
    });
  });
});
