// The ops path writes nothing to client-side storage, per ADR-0400 and ADR-0700. Faro keeps its session id in memory.
import { expect, test } from "@playwright/test";
import { BASE_URL, NO_SESSION } from "../fixtures/env";

test.use({ storageState: NO_SESSION });

test("the RUM path writes no cookie, localStorage, or sessionStorage", async ({ page }) => {
  // The first RUM request proves that Faro started, so an empty store is a result and not a page that never loaded.
  const rum = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/rum" && r.method() === "POST");
  await page.goto(`${BASE_URL}/`);
  await rum;
  await page.reload();
  await page.waitForLoadState("networkidle");

  const stored = await page.evaluate(() => ({
    local: Object.keys(window.localStorage),
    session: Object.keys(window.sessionStorage),
    cookie: document.cookie,
  }));
  const faro = (keys: string[]) => keys.filter((k) => k.startsWith("com.grafana.faro"));
  expect(faro(stored.local), "localStorage").toEqual([]);
  expect(faro(stored.session), "sessionStorage").toEqual([]);
  expect(stored.cookie, "document.cookie").not.toContain("faro");
});
