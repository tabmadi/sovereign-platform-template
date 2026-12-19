// Every ops dashboard is behind the same gate, per ADR-0306. It denies no session, forbids an AAL1 product session, and allows an AAL2 operator.
// One table, so a new tool is one row and not a copied file.
import { expect, test } from "@playwright/test";
import { expectAal1Forbidden, expectOperatorAllowed, expectUnauthenticatedDenied } from "../fixtures/dashboard";
import { OPERATOR_STATE, opsURL } from "../fixtures/env";

// `title` is the document title that the tool's SPA sets when it paints. A tool without one is proven by its own spec.
const TOOLS: Array<{ tool: string; title?: RegExp }> = [
  { tool: "argocd", title: /Argo CD/ },
  { tool: "headlamp", title: /Headlamp/ },
  { tool: "hubble", title: /Hubble/ },
  { tool: "pgweb", title: /pgweb/i },
  { tool: "temporal", title: /Workflows|Temporal/ },
  { tool: "seaweedfs", title: /SeaweedFS Admin/ },
  { tool: "grafana" },
  { tool: "mailpit" },
  { tool: "admin" },
];

for (const { tool, title } of TOOLS) {
  test.describe(`${tool} ops dashboard`, () => {
    test("gated: unauthenticated is denied", async () => {
      await expectUnauthenticatedDenied(tool);
    });

    test("gated: AAL1 product session is forbidden", { tag: ["@AUZ-002"] }, async () => {
      await expectAal1Forbidden(tool);
    });

    test(`gated: AAL2 operator passes the dashboard:${tool}#view grant`, { tag: ["@AUZ-001", "@AUZ-006"] }, async () => {
      await expectOperatorAllowed(tool);
    });

    if (title) {
      test.describe("renders behind AAL2", () => {
        test.use({ storageState: OPERATOR_STATE });
        test("paints at the subdomain root", async ({ page }) => {
          // A SPA that never paints leaves an empty title. Its console errors and refused requests name the cause.
          const problems: string[] = [];
          page.on("console", (m) => m.type() === "error" && problems.push(m.text().slice(0, 300)));
          page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
          await page.goto(`${opsURL(tool)}/`);
          await expect(page).not.toHaveURL(/\/auth\/login/);
          try {
            await expect(page).toHaveTitle(title, { timeout: 30_000 });
          } catch (error) {
            throw new Error(`${error instanceof Error ? error.message : String(error)}\n${problems.join("\n")}`);
          }
        });
      });
    }
  });
}
