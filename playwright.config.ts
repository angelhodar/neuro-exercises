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
      workers: 2,
    },
    {
      name: "exercises",
      testDir: "./app/exercises",
      testMatch: "**/app/exercises/*/*.spec.ts",
      workers: 2,
    },
  ],
  reporter: [
    ["./tests/support/secret-reporter.ts"],
    ["list"],
    ["html", { open: "never" }],
  ],
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : undefined,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: previewBaseUrl(),
    extraHTTPHeaders: deploymentHeaders(),
    screenshot: "only-on-failure",
    // Deployment bypass credentials must not be retained in browser traces.
    trace: "off",
  },
});
