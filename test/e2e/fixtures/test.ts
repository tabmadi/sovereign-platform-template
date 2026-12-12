// The Playwright `test` of every spec. Each browser context sends Global Privacy Control. So the analytics prompt of
// ADR-0700 never covers the page under test, and the visual baselines stay valid.
import { test as base } from "@playwright/test";

export * from "@playwright/test";

function sendPrivacySignal(): void {
  Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { configurable: true, get: () => true });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(sendPrivacySignal);
    await use(context);
  },
  // A spec that opens its own context, such as an anonymous one, gets the signal too.
  browser: [
    async ({ browser }, use) => {
      const open = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await open(options);
        await context.addInitScript(sendPrivacySignal);
        return context;
      };
      await use(browser);
    },
    { scope: "worker" },
  ],
});
