import { setTimeout as delay } from "node:timers/promises";
import type {
  AgentBrowserMcpClient,
  VercelSandboxStdinHost,
} from "@agent-browser/sandbox/vercel";
import { Sandbox } from "@vercel/sandbox";
import { z } from "zod";
import { SANDBOX_PROJECT_DIR } from "../lib/sandbox";
import {
  AGENT_BROWSER_IMAGE,
  installAgentBrowser,
} from "./agent-browser-sandbox";
import {
  getReviewCredential,
  preparePiReviewer,
  reviewColorSequenceWithPi,
} from "./pi-browser-review";

const EXERCISE_PATH = "/exercises/color-sequence";
const EXERCISE_SOURCE = `${SANDBOX_PROJECT_DIR}/app${EXERCISE_PATH}/color-sequence.exercise.tsx`;
const DEV_LOG = "/tmp/exercise-review-next.log";
const SNAPSHOT_ID = /^snap_[a-zA-Z0-9]+$/;
const CELL_LABEL = /^Celda [12]$/;
const SCORE = /\b[01]\/1\b/;
const HIGHLIGHTED = 'button[data-highlighted="true"]:disabled';
const AVAILABLE_CELL = 'button[aria-label^="Celda "]:not(:disabled)';
const mcpResponse = z.object({
  response: z.object({ data: z.record(z.string(), z.unknown()).optional() }),
});

async function preparePreview(preview: Sandbox) {
  // This spike exposes a public Sandbox port and only serves a synthetic fixture.
  const checked = await preview.runCommand({
    args: [
      "-c",
      [
        'for f in .env .env.local .env.development .env.development.local; do test ! -e "$f" || exit 1; done',
        "cmp -s lib/db/index.ts lib/db/index.sandbox.ts || exit 1",
        'for page in page config/page results/page; do cmp -s "app/exercises/[slug]/$page.tsx" "app/exercises/[slug]/$page.sandbox.tsx" || exit 1; done',
        "git rev-parse HEAD && node --version",
      ].join("\n"),
    ],
    cmd: "sh",
    cwd: SANDBOX_PROJECT_DIR,
  });
  if (checked.exitCode !== 0) {
    throw new Error(
      "Expected a clean exercise base snapshot with sandbox routes and database adapter"
    );
  }
  console.log(`Preview source and Node:\n${(await checked.stdout()).trim()}`);

  const exercise = {
    description: "Ejercicio sintético para la revisión automática",
    displayName: "Secuencia de Colores",
    id: 1,
    slug: "color-sequence",
  };
  const encodedExercise = Buffer.from(JSON.stringify(exercise)).toString(
    "base64"
  );
  await preview.runCommand({
    args: ["-c", `exec pnpm run dev > ${DEV_LOG} 2>&1`],
    cmd: "sh",
    cwd: SANDBOX_PROJECT_DIR,
    detached: true,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      SANDBOX_EXERCISE_BASE64: encodedExercise,
      SANDBOX_PREVIEW: "1",
    },
  });
}

async function waitForPreview(preview: Sandbox, url: URL) {
  const deadline = Date.now() + 90_000;
  let lastStatus = "unreachable";
  while (Date.now() < deadline) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- Wait for a single preview to compile.
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
      });
      // oxlint-disable-next-line no-await-in-loop -- Close each probe before issuing the next.
      await response.body?.cancel();
      if (response.ok) {
        return;
      }
      lastStatus = String(response.status);
    } catch {
      lastStatus = "unreachable";
    }
    // oxlint-disable-next-line no-await-in-loop -- Pace the readiness probes.
    await delay(1000);
  }
  const log = await preview.runCommand("tail", ["-30", DEV_LOG]);
  throw new Error(
    `Preview did not become ready (${lastStatus}):\n${await log.stdout()}`
  );
}

function browserActions(client: AgentBrowserMcpClient, session: string) {
  return async (tool: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool(`agent_browser_${tool}`, {
      ...args,
      session,
    });
    if (result.isError) {
      throw new TypeError(
        `${tool}: ${result.content[0]?.text?.slice(0, 2000) ?? "failed"}`
      );
    }
    return mcpResponse.safeParse(result.structuredContent).data?.response.data;
  };
}

async function readHighlightedCell(act: ReturnType<typeof browserActions>) {
  await act("wait_for_selector", {
    selector: HIGHLIGHTED,
    state: "visible",
    waitTimeoutMs: 12_000,
  });
  const data = await act("get_attr", {
    name: "aria-label",
    selector: HIGHLIGHTED,
  });
  return z.string().regex(CELL_LABEL).parse(data?.value);
}

async function playColorSequence(
  client: AgentBrowserMcpClient,
  url: URL,
  session: string
) {
  const act = browserActions(client, session);
  const startedAt = performance.now();
  try {
    await act("open", {
      allowedDomains: [url.hostname],
      url: url.href,
      webmcp: false,
    });
    await act("wait_for_text", { text: "Número de ensayos" });
    for (const [label, value] of [
      ["Número de ensayos", "1"],
      ["Número de celdas", "2"],
      ["Longitud de la secuencia", "2"],
      ["Intervalo de iluminación (ms)", "5000"],
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- Every field shares the same browser session.
      await act("find", {
        action: "fill",
        locator: "label",
        text: value,
        value: label,
      });
    }
    await act("find", {
      action: "click",
      exact: true,
      locator: "role",
      name: "Comenzar",
      value: "button",
    });
    await act("wait_for_text", { text: "Empezar" });
    await act("find", {
      action: "click",
      exact: true,
      locator: "role",
      name: "Empezar",
      value: "button",
    });

    const first = await readHighlightedCell(act);
    // Wait for the gap so two flashes of the same cell count separately.
    await act("wait_for_selector", {
      selector: HIGHLIGHTED,
      state: "hidden",
      waitTimeoutMs: 12_000,
    });
    const second = await readHighlightedCell(act);
    const observedCells = [first, second];
    await act("wait_for_selector", {
      selector: AVAILABLE_CELL,
      waitTimeoutMs: 12_000,
    });
    for (const cell of observedCells) {
      // oxlint-disable-next-line no-await-in-loop -- Reproduce the observed order.
      await act("click", { selector: `button[aria-label="${cell}"]` });
    }

    await act("wait_for_text", { text: "Resultados: Secuencia de Colores" });
    const location = await act("get_url");
    const resultsUrl = new URL(z.string().parse(location?.url));
    if (
      resultsUrl.origin !== url.origin ||
      resultsUrl.pathname !== `${EXERCISE_PATH}/results`
    ) {
      throw new Error("The browser did not reach the exercise results route");
    }
    const result = await act("snapshot", { compact: true, interactive: false });
    const tree = z.string().parse(result?.snapshot);
    const score = SCORE.exec(tree)?.[0];
    if (!score) {
      throw new Error("The results page did not report a one-trial score");
    }
    return {
      elapsedMs: Math.round(performance.now() - startedAt),
      observedCells,
      score,
    };
  } finally {
    await act("close");
  }
}

async function invertFixtureScoring(preview: Sandbox) {
  const source = (
    await preview.readFileToBuffer({ path: EXERCISE_SOURCE })
  )?.toString("utf-8");
  const correctField = "        isCorrect,";
  if (!source || source.split(correctField).length !== 2) {
    throw new Error(
      "The base snapshot does not contain the expected Color Sequence fixture"
    );
  }
  await preview.writeFiles([
    {
      content: Buffer.from(
        source.replace(correctField, "        isCorrect: !isCorrect,")
      ),
      path: EXERCISE_SOURCE,
    },
  ]);
}

async function checkFixture(preview: Sandbox) {
  const common = { cmd: "pnpm", cwd: SANDBOX_PROJECT_DIR };
  const [types, lint] = await Promise.all([
    preview.runCommand({ ...common, args: ["run", "ts-check"] }),
    preview.runCommand({
      ...common,
      args: ["run", "check", `app${EXERCISE_PATH}`],
    }),
  ]);
  if (types.exitCode !== 0 || lint.exitCode !== 0) {
    throw new Error(
      `Scoring fixture did not pass static validation:\n${(await types.output("both")).slice(-2000)}\n${(await lint.output("both")).slice(-2000)}`
    );
  }
  console.log("Scoring fixture passed type and lint checks");
}

async function runPiExperiment(
  preview: Sandbox,
  browser: Sandbox,
  url: URL,
  credential: string
) {
  await preparePiReviewer(browser, url, credential);
  console.log("Pinned Pi installed in the browser VM");
  const resultsPath = `${EXERCISE_PATH}/results`;
  const baseline = await reviewColorSequenceWithPi(browser, url, resultsPath);
  console.log("Baseline report:", JSON.stringify(baseline, null, 2));
  await invertFixtureScoring(preview);
  await checkFixture(preview);
  const regression = await reviewColorSequenceWithPi(browser, url, resultsPath);
  console.log(
    "Scoring regression report:",
    JSON.stringify(regression, null, 2)
  );
  if (
    baseline.configuration.status !== "pass" ||
    baseline.playback.status !== "pass" ||
    baseline.scoring.status !== "pass" ||
    baseline.scoring.score !== "1/1" ||
    regression.configuration.status !== "pass" ||
    regression.playback.status !== "pass" ||
    regression.scoring.status !== "fail" ||
    regression.scoring.score !== "0/1"
  ) {
    throw new Error(
      "Pi did not verify the expected difference between the fixtures"
    );
  }
}

async function main() {
  const [snapshotId, mode, ...rest] = process.argv.slice(2);
  if (
    !(snapshotId && SNAPSHOT_ID.test(snapshotId)) ||
    (mode !== undefined && mode !== "--pi") ||
    rest.length > 0
  ) {
    throw new Error(
      "Usage: pnpm exec tsx scripts/agent-browser-review-spike.ts <snap_ID> [--pi]"
    );
  }
  const browserSnapshotId = process.env.AGENT_BROWSER_SNAPSHOT_ID;
  if (browserSnapshotId !== undefined && !SNAPSHOT_ID.test(browserSnapshotId)) {
    throw new Error("AGENT_BROWSER_SNAPSHOT_ID must be a Sandbox snapshot ID");
  }
  if (mode === "--pi" && !browserSnapshotId) {
    throw new Error("The Pi experiment requires AGENT_BROWSER_SNAPSHOT_ID");
  }
  const credential = mode === "--pi" ? getReviewCredential() : undefined;
  const { startAgentBrowserMcp } =
    await import("@agent-browser/sandbox/vercel");
  const suffix = crypto.randomUUID().slice(0, 8);
  const timeout = 10 * 60_000;
  const preview = await Sandbox.create({
    name: `review-spike-preview-${suffix}`,
    networkPolicy: { allow: ["fonts.googleapis.com", "fonts.gstatic.com"] },
    persistent: false,
    ports: [3000],
    source: { snapshotId, type: "snapshot" },
    timeout,
  });

  console.log(`Restored ${snapshotId} into ${preview.name}`);
  try {
    const startedAt = performance.now();
    const url = new URL(`${EXERCISE_PATH}/config`, preview.domain(3000));
    await preparePreview(preview);
    await waitForPreview(preview, url);
    console.log(
      `Preview ready in ${Math.round(performance.now() - startedAt)} ms`
    );

    const browserStartedAt = performance.now();
    const networkPolicy = { allow: [url.hostname] };
    const browser = await Sandbox.create({
      ...(browserSnapshotId
        ? {
            networkPolicy: credential
              ? { allow: ["registry.npmjs.org"] }
              : networkPolicy,
            source: {
              snapshotId: browserSnapshotId,
              type: "snapshot" as const,
            },
          }
        : { image: AGENT_BROWSER_IMAGE }),
      name: `review-spike-browser-${suffix}`,
      persistent: false,
      timeout,
    });
    try {
      if (browserSnapshotId) {
        console.log(`Restored ${browserSnapshotId} into ${browser.name}`);
      } else {
        console.log(`Installing agent-browser and Chrome in ${browser.name}`);
        await installAgentBrowser(browser);
        await browser.update({ networkPolicy });
      }
      if (credential) {
        await runPiExperiment(preview, browser, url, credential);
        return;
      }
      const stdinHost: VercelSandboxStdinHost = {
        runCommand: ({ args, ...options }) =>
          browser.runCommand({ ...options, args: [...args] }),
      };
      // The fixed script calls find/get_attr, which are outside the core profile.
      const mcp = await startAgentBrowserMcp(stdinHost, {
        args: ["--tools", "all"],
        timeout: 40_000,
      });
      console.log(
        `Browser sandbox and MCP ready in ${Math.round(performance.now() - browserStartedAt)} ms`
      );
      try {
        const baseline = await playColorSequence(mcp, url, "baseline");
        console.log("Baseline:", baseline);
        if (baseline.score !== "1/1") {
          throw new Error(
            `Expected 1/1 after replaying the sequence; got ${baseline.score}`
          );
        }
        await invertFixtureScoring(preview);
        await checkFixture(preview);
        const regression = await playColorSequence(mcp, url, "broken-scoring");
        console.log("Scoring regression:", regression);
        if (regression.score !== "0/1") {
          throw new Error(
            `Expected to detect the fixture regression; got ${regression.score}`
          );
        }
      } finally {
        await mcp.close();
      }
    } finally {
      await browser.stop();
      console.log(`Stopped ${browser.name}`);
    }
  } finally {
    await preview.stop();
    console.log(`Stopped ${preview.name}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
