import "server-only";

import { readFile } from "node:fs/promises";
import { Sandbox } from "@vercel/sandbox";
import { createReviewPreviewSandbox } from "@/lib/ai/agents/common/exercise-workspace";
import { collectReviewScreenshots } from "@/lib/ai/agents/reviewer/evidence";
import {
  createReviewBrowserEnv,
  PI_DIR,
  preparePiSession,
  readPiAnswer,
  runPiSession,
} from "@/lib/ai/agents/reviewer/pi-runtime";
import { REVIEW_INSTRUCTIONS } from "@/lib/ai/agents/reviewer/prompt";
import {
  functionalReviewReportSchema,
  MAX_REVIEW_SCREENSHOTS,
  MAX_SCREENSHOT_BYTES,
} from "@/lib/ai/agents/reviewer/report";
import {
  EVIDENCE_DIR,
  REVIEW_TOOLS,
} from "@/lib/ai/agents/reviewer/tools/browser-tools";
import { config } from "@/lib/config.client";
import type { Exercise } from "@/lib/db/schema";
import { getSandboxNamespace } from "@/lib/sandbox/identity";

const BROWSER_MCP_PATH = `${PI_DIR}/browser-mcp.ts`;

async function runBrowserReview(
  browser: Sandbox,
  url: URL,
  brief: string,
  signal: AbortSignal
) {
  // Check the exercise URL from the browser VM. A startup or compile error
  // belongs to the run.
  const ready = await browser.runCommand({
    args: [
      "--fail",
      "--silent",
      "--retry",
      "6",
      "--retry-all-errors",
      "--retry-delay",
      "2",
      "--max-time",
      "55",
      "--output",
      "/dev/null",
      "--write-out",
      "%{http_code}",
      url.href,
    ],
    cmd: "curl",
    signal: AbortSignal.any([signal, AbortSignal.timeout(65_000)]),
  });
  if (
    ready.exitCode !== 0 ||
    (await ready.stdout({ signal })).trim() !== "200"
  ) {
    throw new Error("The exercise preview did not become ready");
  }

  const env = createReviewBrowserEnv(url);
  const opened = await browser.runCommand({
    args: ["open", url.href],
    cmd: "agent-browser",
    env,
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (opened.exitCode !== 0) {
    throw new Error("Could not open the assigned exercise preview");
  }
  const output = await runPiSession({
    brief,
    browser,
    env,
    instructions: REVIEW_INSTRUCTIONS,
    seconds: 170,
    signal,
    tools: REVIEW_TOOLS,
  });
  const report = functionalReviewReportSchema.parse(readPiAnswer(output));
  const screenshots = await collectReviewScreenshots(browser, report, signal);
  return { report, screenshots };
}

export async function runCheckpointReview({
  brief,
  browserSnapshot,
  checkpointBlobKey,
  credential,
  exercise,
  generationId,
  reviewId,
  signal,
}: {
  brief: string;
  browserSnapshot: string;
  checkpointBlobKey: string;
  credential: string;
  exercise: Exercise;
  generationId: number;
  reviewId: string;
  signal: AbortSignal;
}) {
  const browserMcp = await readFile(
    "lib/ai/agents/reviewer/tools/browser-mcp.ts",
    { signal }
  );
  const namespace = getSandboxNamespace();
  const [previewResult, browserResult] = await Promise.allSettled([
    createReviewPreviewSandbox({
      checkpointBlobKey,
      exercise,
      generationId,
      reviewId,
      signal,
    }),
    Sandbox.create({
      name: `review-browser-${reviewId}`,
      networkPolicy: "deny-all",
      persistent: false,
      ports: [],
      signal,
      source: { snapshotId: browserSnapshot, type: "snapshot" },
      tags: { namespace, purpose: "exercise-review-browser" },
      timeout: 5 * 60 * 1000,
    }),
  ]);
  try {
    if (previewResult.status === "rejected") {
      throw new Error("Could not prepare the exercise preview");
    }
    if (browserResult.status === "rejected") {
      throw new Error("Could not prepare the reviewer browser");
    }

    const { url } = previewResult.value;
    const browser = browserResult.value;
    const mediaUrl = config.NEXT_PUBLIC_BLOB_URL;
    const mediaHost = mediaUrl ? new URL(mediaUrl).hostname : null;
    await preparePiSession({
      browser,
      credential,
      hosts: {
        ...(mediaHost && {
          [mediaHost]: [
            {
              match: { method: ["GET", "HEAD"] },
              transform: [{ headers: { Host: mediaHost } }],
            },
            { response: { statusCode: 403 } },
          ],
        }),
        [url.hostname]: [],
      },
      mcp: {
        args: [
          BROWSER_MCP_PATH,
          EVIDENCE_DIR,
          String(MAX_REVIEW_SCREENSHOTS),
          String(MAX_SCREENSHOT_BYTES),
          ...REVIEW_TOOLS,
        ],
        command: "node",
      },
      signal,
      tools: REVIEW_TOOLS,
    });
    await browser.writeFiles(
      [{ content: browserMcp, path: BROWSER_MCP_PATH }],
      { signal }
    );
    return await runBrowserReview(browser, url, brief, signal);
  } finally {
    const sandboxes = [
      previewResult.status === "fulfilled" ? previewResult.value.sandbox : null,
      browserResult.status === "fulfilled" ? browserResult.value : null,
    ];
    await Promise.all(
      sandboxes
        .filter((sandbox) => sandbox !== null)
        .map(async (sandbox) => {
          try {
            await sandbox.stop({ signal: AbortSignal.timeout(8000) });
          } catch {
            console.error("Could not stop a disposable review sandbox");
          }
        })
    );
  }
}
