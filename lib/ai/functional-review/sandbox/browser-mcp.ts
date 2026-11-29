import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

type RequestId = string | number | null;

interface McpTool {
  description?: string;
  inputSchema: { properties?: Record<string, unknown>; type: string };
  name: string;
}

interface McpMessage {
  id?: RequestId;
  jsonrpc: "2.0";
  method?: string;
  params?: { arguments?: Record<string, unknown>; name?: string };
  result?: {
    content?: { type: string }[];
    isError?: boolean;
    tools?: McpTool[];
  };
}

const [evidenceDir, screenshotLimit, byteLimit, ...toolNames] =
  process.argv.slice(2);
const session = process.env.AGENT_BROWSER_SESSION;
const maxScreenshots = Number(screenshotLimit);
const maxBytes = Number(byteLimit);
if (
  !session ||
  !evidenceDir ||
  !Number.isSafeInteger(maxScreenshots) ||
  maxScreenshots < 1 ||
  !Number.isSafeInteger(maxBytes) ||
  maxBytes < 1 ||
  toolNames.length === 0
) {
  throw new Error("Missing browser session or screenshot configuration");
}

const allowed = new Set(toolNames.map((name) => `agent_browser_${name}`));
const captures = new Map<RequestId, { artifactId: string; path: string }>();
let screenshotCount = 0;

mkdirSync(evidenceDir, { mode: 0o700, recursive: true });
const mcp = spawn("agent-browser", ["mcp", "--tools", "all"], {
  stdio: ["pipe", "pipe", "inherit"],
});
mcp.on("exit", (code) => process.exit(code ?? 1));
mcp.on("error", () => process.exit(1));
mcp.stdin.on("error", () => process.exit(1));

function reply(message: object) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function toolError(id: RequestId | undefined, text: string) {
  reply({
    id,
    jsonrpc: "2.0",
    result: { content: [{ text, type: "text" }], isError: true },
  });
}

// Forward the peers' JSON-RPC messages intact except for the fields this
// wrapper owns. Tool arguments stay unknown until checked or passed to MCP.
function readMessage(line: string): McpMessage {
  // oxlint-disable-next-line typescript/no-unsafe-return -- Pi and agent-browser speak JSON-RPC on these pipes; keep their untouched fields intact.
  return JSON.parse(line);
}

createInterface({ input: process.stdin })
  .on("line", (line) => {
    const message = readMessage(line);
    if (message.method === "tools/call") {
      const { id, params } = message;
      if (!params?.name || !allowed.has(params.name)) {
        toolError(id, "Tool is not available in this review");
        return;
      }
      const args: Record<string, unknown> = { ...params.arguments, session };
      delete args.extraArgs;

      switch (params.name) {
        case "agent_browser_screenshot": {
          if (id === undefined || screenshotCount >= maxScreenshots) {
            toolError(id, "Screenshot limit reached or request ID missing");
            return;
          }
          screenshotCount += 1;
          const artifactId = randomUUID();
          const screenshot = path.join(evidenceDir, `${artifactId}.png`);
          captures.set(id, { artifactId, path: screenshot });
          params.arguments = { format: "png", path: screenshot, session };
          break;
        }
        case "agent_browser_set_viewport": {
          const { width, height } = args;
          if (
            typeof width !== "number" ||
            !Number.isInteger(width) ||
            width < 320 ||
            width > 1600 ||
            typeof height !== "number" ||
            !Number.isInteger(height) ||
            height < 320 ||
            height > 1200
          ) {
            toolError(id, "Use a viewport between 320×320 and 1600×1200");
            return;
          }
          params.arguments = { height, scale: 1, session, width };
          break;
        }
        default: {
          params.arguments = args;
        }
      }
    }
    mcp.stdin.write(`${JSON.stringify(message)}\n`);
  })
  .on("close", () => mcp.stdin.end());

createInterface({ input: mcp.stdout }).on("line", (line) => {
  const message = readMessage(line);
  const { id, result } = message;
  if (Array.isArray(result?.tools)) {
    result.tools = result.tools.filter((tool) => allowed.has(tool.name));
    for (const tool of result.tools) {
      if (tool.inputSchema.properties) {
        delete tool.inputSchema.properties.session;
      }
      if (tool.name === "agent_browser_screenshot") {
        tool.description =
          "Capture the current viewport as visual evidence. Returns an image and its artifactId.";
        tool.inputSchema = { properties: {}, type: "object" };
      }
    }
  }
  const capture = id === undefined ? undefined : captures.get(id);
  if (id !== undefined && capture) {
    captures.delete(id);
    if (result && !result.isError) {
      const size = statSync(capture.path, { throwIfNoEntry: false })?.size;
      const images = result.content?.filter((part) => part.type === "image");
      if (!size || size > maxBytes || images?.length !== 1) {
        toolError(id, "No screenshot was captured within the size limit");
        return;
      }
      reply({
        id,
        jsonrpc: "2.0",
        result: {
          content: [
            { text: `artifactId: ${capture.artifactId}`, type: "text" },
            ...images,
          ],
          structuredContent: { artifactId: capture.artifactId },
        },
      });
      return;
    }
  }
  reply(message);
});
