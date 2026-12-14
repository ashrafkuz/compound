import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "apps/worker/**/*.test.ts", "apps/mock-ats/**/*.test.ts", "apps/web/lib/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/e2e/**"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    setupFiles: ["./vitest.setup.ts"],
  },
});
