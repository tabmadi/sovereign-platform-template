import { defineConfig } from "vitest/config";

// The tests of the shared TypeScript libraries, the admin console, and desk, on Node.js with two workers, per ADR-0110.
export default defineConfig({
  test: {
    include: ["libs/ts/**/*.test.ts", "apps/admin/src/**/*.test.ts", "apps/desk/src/**/*.test.ts"],
    maxWorkers: 2,
    // The first test of a file loads its modules and ICU data cold. On a busy CI disk that alone can pass 5 seconds.
    testTimeout: 30_000,
  },
});
