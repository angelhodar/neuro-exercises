import { randomUUID } from "node:crypto";
import { test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { cleanupRun, setupRun } from "@/tests/support/e2e-api";
import { deploymentHeaders } from "@/tests/support/preview-environment";
import { signInUser } from "@/tests/support/sign-in";

type TestRun = Awaited<ReturnType<typeof setupRun>>;

export const publicTest = base.extend<{
  testRun: TestRun;
  withDraft: boolean;
  withMedia: boolean;
}>({
  withDraft: [false, { option: true }],
  withMedia: [false, { option: true }],
  testRun: async ({ baseURL, withMedia, withDraft }, runTest, testInfo) => {
    if (!baseURL) {
      throw new Error("A test application origin is required");
    }
    const runId = randomUUID();
    testInfo.annotations.push({ description: runId, type: "e2e-run" });
    try {
      await runTest(await setupRun(baseURL, runId, { withMedia, withDraft }));
    } finally {
      await cleanupRun(baseURL, runId);
    }
  },
});

export const test = publicTest.extend<{
  professional: TestRun["professional"];
  openAsStranger: (url: string) => Promise<Page>;
}>({
  openAsStranger: async ({ browser, baseURL, testRun }, runTest) => {
    const context = await browser.newContext({
      baseURL,
      extraHTTPHeaders: deploymentHeaders(),
    });
    try {
      // Space out logins by doing the owner's work before the privacy check.
      await runTest(async (url) => {
        await signInUser(context.request, testRun.stranger);
        const page = await context.newPage();
        await page.goto(url);
        return page;
      });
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
