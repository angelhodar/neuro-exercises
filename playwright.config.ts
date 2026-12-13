import { defineConfig, devices } from "@playwright/test";
import {
  deploymentHeaders,
  previewBaseUrl,
} from "@/tests/support/preview-environment";

export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  projects: [
    {
      name: "general",
      testDir: "./tests/e2e",
      testMatch: "**/*.spec.ts",
      // These flows share the preview's per-IP login rate limit.
      workers: 1,
    },
    {
      name: "exercises",
      testDir: "./app/exercises",
      testMatch: "**/app/exercises/*/*.spec.ts",
    },
  ],
  reporter: [
    ["./tests/support/secret-reporter.ts"],
    ["list"],
    ["html", { open: "never" }],
  ],
  retries: process.env.CI ? 1 : 0,
  // Anonymous gameplay can run alongside authenticated workflows.
  workers: process.env.CI ? 2 : undefined,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: previewBaseUrl(),
    extraHTTPHeaders: deploymentHeaders(),
    screenshot: "only-on-failure",
    // Deployment bypass credentials must not be retained in browser traces.
    trace: "off",
  },
});
