import { randomUUID } from "node:crypto";
import { test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { cleanupRun, setupRun } from "@/tests/support/e2e-api";
import { deploymentHeaders } from "@/tests/support/preview-environment";
import { signInUser } from "@/tests/support/sign-in";

type TestRun = Awaited<ReturnType<typeof setupRun>>;

export const publicTest = base.extend<{
  testRun: TestRun;
  withMedia: boolean;
}>({
  withMedia: [false, { option: true }],
  testRun: async ({ baseURL, withMedia }, runTest, testInfo) => {
    if (!baseURL) {
      throw new Error("A test application origin is required");
    }
    const runId = randomUUID();
    testInfo.annotations.push({ description: runId, type: "e2e-run" });
    try {
      await runTest(await setupRun(baseURL, runId, withMedia));
    } finally {
      await cleanupRun(baseURL, runId);
    }
  },
});

export const test = publicTest.extend<{
  professional: TestRun["professional"];
  strangerPage: Page;
}>({
  strangerPage: async ({ browser, baseURL, testRun }, runTest) => {
    const context = await browser.newContext({
      baseURL,
      extraHTTPHeaders: deploymentHeaders(),
    });
    try {
      await signInUser(context.request, testRun.stranger);
      await runTest(await context.newPage());
    } finally {
      await context.close();
    }
  },
  professional: [
    async ({ page, testRun }, runTest) => {
      const user = testRun.professional;
      await signInUser(page.request, user);
      await runTest(user);
    },
    { auto: true },
  ],
});
