import { withBotId } from "botid/next/config";
import type { NextConfig } from "next";

// Exercise preview sandboxes set SANDBOX_PREVIEW=1 in their .env (see
// lib/ai/agents/common/exercise-workspace.ts) before the dev server starts.
const isSandboxPreview = process.env.SANDBOX_PREVIEW === "1";

const nextConfig: NextConfig = {
  // For sandbox previews.
  allowedDevOrigins: ["*.vercel.run"],
  ...(isSandboxPreview ? { devIndicators: false as const } : {}),
  images: {
    remotePatterns: [
      {
        hostname: "**",
        protocol: "https",
      },
    ],
  },
  logging: {
    incomingRequests: {
      // Next's dev access log uses the raw URL, including share tokens and queries.
      ignore: [/^\/s(?:\/|$)/u, /\?/u],
    },
  },
  // The review route copies this source file into the Node 26 browser sandbox.
  outputFileTracingIncludes: {
    "/api/functional-reviews/*": [
      "./lib/ai/agents/reviewer/tools/browser-mcp.ts",
    ],
  },
  reactCompiler: true,
  // Turbopack cannot bundle the Pi harness's QuickJS WASI dependency.
  serverExternalPackages: ["@ai-sdk/harness-pi"],
};

export default withBotId(nextConfig);
