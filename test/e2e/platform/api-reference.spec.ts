// The anonymous API reference, per ADR-0303: RapiDoc renders the public contract, and the page reaches no other origin.
import { expect, test } from "@playwright/test";
import { BASE_URL } from "../fixtures/env";

test("anyone reads the public contract, and the page loads nothing from another origin", async ({ page }) => {
  const origin = new URL(BASE_URL).origin;
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== origin) {
      elsewhere.push(request.url());
    }
  });
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });

  await page.goto(`${BASE_URL}/en/docs/api`);
  await expect(page.locator("rapi-doc").getByText("List all products.").first()).toBeVisible();
  await expect(page.locator("rapi-doc").getByRole("button", { name: /try/i })).toHaveCount(0);

  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});
