import { getVercelOidcToken } from "@vercel/oidc";
import type { NetworkPolicy, Sandbox } from "@vercel/sandbox";
import { z } from "zod";

const PI_PACKAGE = "@earendil-works/pi-coding-agent@1.6.1";
const GATEWAY_HOST = "ai-gateway.vercel.sh";
const MODEL = "anthropic/claude-sonnet-5.5";
export const PI_DIR = "/vercel/sandbox/pi-review";
const GATEWAY_PLACEHOLDER = "sandbox-pi-review";
export const BROWSER_TOOLS = [
  "click",
  "fill",
  "get_attr",
  "snapshot",
  "wait_for_selector",
  "wait_for_text",
];
export const MCP_TOOL_PREFIX = "mcp__browser__agent_browser_";
const JSON_FENCE_START = /^```(?:json)?\r?\n/;

const assistantMessageEnd = z.object({
  message: z.object({
    content: z.array(
      z.object({ text: z.string().optional(), type: z.string() })
    ),
    role: z.literal("assistant"),
    stopReason: z.string(),
  }),
  type: z.literal("message_end"),
});

export async function getReviewCredential() {
  if (process.env.AI_GATEWAY_API_KEY) {
    return process.env.AI_GATEWAY_API_KEY;
  }
  try {
    return await getVercelOidcToken();
  } catch {
    throw new Error(
      "Pi review requires AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN (run with vercel env run)"
    );
  }
}

export async function preparePiSession({
  browser,
  credential,
  hosts,
  mcp,
  signal,
  tools,
}: {
  browser: Sandbox;
  credential: string;
  hosts: Exclude<
    NonNullable<Exclude<NetworkPolicy, string>["allow"]>,
    string[]
  >;
  mcp: { args: string[]; command: string };
  signal?: AbortSignal;
  tools: string[];
}) {
  const installed = await browser.runCommand({
    args: ["install", "--global", PI_PACKAGE],
    cmd: "npm",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(90_000)])
      : AbortSignal.timeout(90_000),
  });
  if (installed.exitCode !== 0) {
    throw new Error(
      `Pinned Pi installation failed (exit ${installed.exitCode})`
    );
  }
  const networkPolicy: NetworkPolicy = {
    allow: {
      ...hosts,
      [GATEWAY_HOST]: [
        {
          match: {
            headers: [
              {
                key: { exact: "x-api-key" },
                value: { exact: GATEWAY_PLACEHOLDER },
              },
            ],
            method: ["POST"],
            path: { exact: "/v1/messages" },
          },
          transform: [
            {
              headers: {
                Authorization: `Bearer ${credential}`,
                Host: GATEWAY_HOST,
              },
            },
          ],
        },
        { response: { statusCode: 403 } },
      ],
    },
  };
  try {
    await browser.update({ networkPolicy }, { signal });
  } catch {
    // A failed policy update may carry credentials in the original error.
    throw new Error(
      "Could not configure the browser VM's Gateway egress policy"
    );
  }
  await browser.writeFiles(
    [
      {
        content: JSON.stringify({
          autoEnableCodemode: false,
          mcpServers: {
            browser: {
              ...mcp,
              exposure: "hidden",
              toolExposure: Object.fromEntries(
                tools.map((name) => [`agent_browser_${name}`, "direct"])
              ),
            },
          },
        }),
        path: `${PI_DIR}/mcp.json`,
      },
      {
        content: JSON.stringify({
          compaction: { enabled: false },
          enableInstallTelemetry: false,
          retry: { enabled: false },
        }),
        path: `${PI_DIR}/settings.json`,
      },
    ],
    { signal }
  );
}

export function readPiAnswer(output: string): unknown {
  const finalMessage = output
    .trim()
    .split("\n")
    .map((line) => assistantMessageEnd.safeParse(JSON.parse(line)))
    .findLast((event) => event.success)?.data.message;
  if (finalMessage?.stopReason !== "stop") {
    throw new Error(
      `Pi ended without a final report (${finalMessage?.stopReason ?? "no answer"})`
    );
  }
  const text = finalMessage.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
  const fence = JSON_FENCE_START.exec(text);
  const closingFence = "\n```";
  const json =
    fence && text.endsWith(closingFence)
      ? text.slice(fence[0].length, -closingFence.length)
      : text;
  return JSON.parse(json);
}

export function createReviewBrowserEnv(url: URL) {
  return {
    AGENT_BROWSER_ALLOWED_DOMAINS: url.hostname,
    AGENT_BROWSER_NO_WEBMCP: "1",
    AGENT_BROWSER_SESSION: `review-${crypto.randomUUID().slice(0, 8)}`,
  };
}

export async function runPiSession({
  brief,
  browser,
  env,
  instructions,
  seconds,
  signal,
  tools,
}: {
  brief: string;
  browser: Sandbox;
  env: Record<string, string>;
  instructions: string;
  seconds: number;
  signal?: AbortSignal;
  tools: string[];
}) {
  await browser.writeFiles([{ content: brief, path: `${PI_DIR}/brief.md` }], {
    signal,
  });
  const result = await browser.runCommand({
    args: [
      "--kill-after=5s",
      `${seconds}s`,
      "pi",
      "--mode",
      "json",
      "--no-session",
      "--no-context-files",
      "--no-skills",
      "--no-extensions",
      "--extension",
      "builtin:mcp",
      "--extension",
      "builtin:codemode",
      "--tools",
      ["codemode", ...tools.map((name) => `${MCP_TOOL_PREFIX}${name}`)].join(
        ","
      ),
      "--provider",
      "vercel-ai-gateway",
      "--model",
      MODEL,
      "--thinking",
      "off",
      "--system-prompt",
      instructions,
      `@${PI_DIR}/brief.md`,
      "Review the assigned preview against the supplied specification.",
    ],
    cmd: "timeout",
    cwd: PI_DIR,
    env: {
      ...env,
      AI_GATEWAY_API_KEY: GATEWAY_PLACEHOLDER,
      PI_CODING_AGENT_DIR: PI_DIR,
    },
    signal,
  });
  if (result.exitCode !== 0) {
    throw new Error(`Headless Pi review failed (exit ${result.exitCode})`);
  }
  return await result.stdout({ signal });
}
