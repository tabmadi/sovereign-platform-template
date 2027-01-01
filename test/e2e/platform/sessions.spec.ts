// How a session ends, per ADR-0304 and OWASP ASVS 5.0 V7.4.
import { type Browser, type Page, expect, test } from "@playwright/test";
import { BASE_URL, NO_SESSION } from "../fixtures/env";
import { gotoFlow, passwordLogin, register, requestThroughRateLimit, throughRateLimit } from "../fixtures/kratos";

const PASSWORD = "Juniper-Ledger-Quartz-82!";
const NEW_PASSWORD = "Harbor-Cobalt-Thistle-57!";

async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, storageState: NO_SESSION });
  return await context.newPage();
}

// Kratos is the authority on a session. The proxy only sees that a cookie exists, so a page is not proof.
async function sessionStatus(page: Page): Promise<number> {
  // The edge limits `/auth/sessions`, and a 429 says nothing about the session.
  const res = await requestThroughRateLimit(() =>
    page.request.get(`${BASE_URL}/auth/sessions/whoami`, { failOnStatusCode: false }),
  );
  return res.status();
}

// The redirect to sign-in passes the Kratos browser flow, which the auth rate limit of the edge covers.
async function asksForSignIn(page: Page): Promise<void> {
  await throughRateLimit(page, async () => {
    await page.goto(`${BASE_URL}/panel`);
    await expect(page).toHaveURL(/\/auth\/login/, { timeout: 20_000 });
  });
}

test.describe("sessions", () => {
  test.use({ storageState: NO_SESSION });
  // Each test registers and signs in, and the edge limits the auth routes, so a test may wait for the window.
  test.beforeEach(() => {
    test.setTimeout(240_000);
  });

  test("sign-out ends the session @smoke", { tag: ["@SES-001"] }, async ({ page }) => {
    const email = `signout-${Date.now()}@e2e.localtest.me`;
    await register(page, email, PASSWORD);
    await passwordLogin(page, email, PASSWORD);
    const signedIn = async () =>
      (await page.context().cookies()).some((c) => c.name === "__Secure-ory_kratos_session");
    // The logout redirect passes the Kratos route of the edge, which the auth rate limit covers.
    await throughRateLimit(page, async () => {
      if (!(await signedIn())) {
        return;
      }
      await page.goto(`${BASE_URL}/panel`);
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect.poll(signedIn, { timeout: 10_000 }).toBe(false);
    });
    await asksForSignIn(page);
  });

  test("a new password ends every other session", { tag: ["@SES-002"] }, async ({ browser }) => {
    const email = `rotate-${Date.now()}@e2e.localtest.me`;
    const here = await freshPage(browser);
    const there = await freshPage(browser);
    await register(here, email, PASSWORD);
    await passwordLogin(here, email, PASSWORD);
    await passwordLogin(there, email, PASSWORD);

    await throughRateLimit(here, async () => {
      await gotoFlow(here, `${BASE_URL}/auth/self-service/settings/browser`, 'input[name="password"]');
      await here.fill('input[name="password"]', NEW_PASSWORD);
      await here.click('button[name="method"][value="password"]');
      await expect(here.getByText(/saved/i)).toBeVisible({ timeout: 20_000 });
    });

    expect(await sessionStatus(there), "the other session ended").toBe(401);
    expect(await sessionStatus(here), "the session that changed the password stays").toBe(200);
  });
  test("the sessions page ends another session", { tag: ["@SES-003"] }, async ({ browser }) => {
    const email = `devices-${Date.now()}@e2e.localtest.me`;
    const here = await freshPage(browser);
    const there = await freshPage(browser);
    await register(here, email, PASSWORD);
    await passwordLogin(here, email, PASSWORD);
    await passwordLogin(there, email, PASSWORD);
    // Registration opens a session too. So the first step ends every other session, and then one other exists.
    await here.goto(`${BASE_URL}/panel/sessions`);
    await here.getByRole("button", { name: "End every other session" }).click();
    await expect(here.getByText("You are not signed in anywhere else.")).toBeVisible({ timeout: 20_000 });
    expect(await sessionStatus(there), "a session that ending all others ended").toBe(401);

    await passwordLogin(there, email, PASSWORD);
    await here.goto(`${BASE_URL}/panel/sessions`);
    const end = here.getByRole("button", { name: "End", exact: true });
    await expect(end).toHaveCount(1);
    await end.click();
    await expect(here.getByText("You are not signed in anywhere else.")).toBeVisible({ timeout: 20_000 });
    expect(await sessionStatus(there), "the ended session").toBe(401);
    expect(await sessionStatus(here), "this session").toBe(200);
  });
});
