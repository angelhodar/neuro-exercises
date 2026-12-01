import { shellQuote } from "@ai-sdk/harness/utils";
import { Sandbox } from "@vercel/sandbox";
import {
  createPiEnvironment,
  createReviewBrowserEnv,
  getReviewCredential,
  MCP_TOOL_PREFIX,
  preparePiSession,
} from "../lib/ai/agents/reviewer/pi-runtime";
import { BROWSER_TOOLS } from "../lib/ai/agents/reviewer/tools/browser-tools";
import { config } from "../lib/config";

const SNAPSHOT_ID = /^snap_[a-zA-Z0-9]+$/;
const TIMEOUT_MS = 10 * 60_000;
const PREVIEW_PORT = 3000;
const exercise = {
  description: "Ejercicio sintético para la revisión manual",
  displayName: "Secuencia de Colores",
  id: 1,
  slug: "color-sequence",
};

async function startPreview(preview: Sandbox, projectDir: string) {
  // Only serve the synthetic fixture from a prepared, credential-free snapshot.
  const checked = await preview.runCommand({
    args: [
      "-ec",
      [
        'for f in .env .env.local .env.development .env.development.local; do test ! -e "$f" || exit 1; done',
        "cmp -s lib/db/index.ts lib/db/index.sandbox.ts",
        'for page in page config/page results/page; do cmp -s "app/exercises/[slug]/$page.tsx" "app/exercises/[slug]/$page.sandbox.tsx" || exit 1; done',
      ].join("\n"),
    ],
    cmd: "sh",
    cwd: projectDir,
  });
  if (checked.exitCode !== 0) {
    throw new Error("Expected a clean exercise base snapshot");
  }
  await preview.runCommand({
    args: ["run", "dev"],
    cmd: "pnpm",
    cwd: projectDir,
    detached: true,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      SANDBOX_EXERCISE_BASE64: Buffer.from(JSON.stringify(exercise)).toString(
        "base64"
      ),
      SANDBOX_PREVIEW: "1",
    },
  });
  return new URL(
    `/exercises/${exercise.slug}/config`,
    preview.domain(PREVIEW_PORT)
  );
}

async function main() {
  const [snapshotId, ...extraArgs] = process.argv.slice(2);
  if (!(snapshotId && SNAPSHOT_ID.test(snapshotId)) || extraArgs.length > 0) {
    throw new Error(
      "Usage: pnpm exec tsx scripts/agent-browser-review-spike.ts <snap_ID>"
    );
  }
  const browserSnapshotId = config.AGENT_BROWSER_SNAPSHOT_ID;
  if (!(browserSnapshotId && SNAPSHOT_ID.test(browserSnapshotId))) {
    throw new Error("Set AGENT_BROWSER_SNAPSHOT_ID to a browser snapshot ID");
  }
  const credential = await getReviewCredential();
  const suffix = crypto.randomUUID().slice(0, 8);
  const preview = await Sandbox.create({
    name: `review-preview-${suffix}`,
    networkPolicy: { allow: ["fonts.googleapis.com", "fonts.gstatic.com"] },
    persistent: false,
    ports: [PREVIEW_PORT],
    source: { snapshotId, type: "snapshot" },
    timeout: TIMEOUT_MS,
  });

  let browser: Sandbox | undefined;
  try {
    const url = await startPreview(preview, config.SANDBOX_PROJECT_DIR);
    browser = await Sandbox.create({
      name: `review-browser-${suffix}`,
      networkPolicy: "deny-all",
      persistent: false,
      source: { snapshotId: browserSnapshotId, type: "snapshot" },
      timeout: TIMEOUT_MS,
    });
    await preparePiSession({
      browser,
      credential,
      hosts: { [url.hostname]: [] },
      mcp: { args: ["mcp", "--tools", "all"], command: "agent-browser" },
      tools: BROWSER_TOOLS,
    });
    const ready = await browser.runCommand({
      args: [
        "--fail",
        "--silent",
        "--retry",
        "12",
        "--retry-all-errors",
        "--retry-delay",
        "2",
        "--retry-max-time",
        "75",
        "--max-time",
        "20",
        "--output",
        "/dev/null",
        url.href,
      ],
      cmd: "curl",
      signal: AbortSignal.timeout(90_000),
    });
    if (ready.exitCode !== 0) {
      throw new Error("The exercise preview did not become ready");
    }

    const env = createReviewBrowserEnv(url);
    const opened = await browser.runCommand({
      args: ["open", url.href],
      cmd: "agent-browser",
      env,
      signal: AbortSignal.timeout(20_000),
    });
    if (opened.exitCode !== 0) {
      throw new Error("Could not open the exercise preview in agent-browser");
    }

    const piEnv = Object.entries(createPiEnvironment(env)).map(
      ([key, value]) => `${key}=${value}`
    );
    const tools = BROWSER_TOOLS.map((name) => `${MCP_TOOL_PREFIX}${name}`).join(
      ","
    );
    const piCommand = [
      `vercel env run -- pnpm exec sandbox exec -i --no-extend-timeout ${browser.name} -- env`,
      ...piEnv,
      "pi --no-session --no-context-files --no-skills --no-extensions",
      `--extension builtin:mcp --tools ${tools}`,
      `--provider vercel-ai-gateway --model ${shellQuote(config.AI_REVIEW_MODEL)}`,
    ].join(" \\\n  ");
    console.info(`Preview: ${url.href}`);
    console.info(`Start Pi:\n${piCommand}`);
    console.info(
      `Stop both sandboxes:\nvercel env run -- pnpm exec sandbox stop ${browser.name} ${preview.name}`
    );
  } catch (error) {
    const cleanup = await Promise.allSettled([preview.stop(), browser?.stop()]);
    if (cleanup.some(({ status }) => status === "rejected")) {
      console.error("Could not stop all setup sandboxes; they will time out.");
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
