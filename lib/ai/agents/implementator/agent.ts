import { createPi } from "@ai-sdk/harness-pi";
import { HarnessAgent } from "@ai-sdk/harness/agent";
import { z } from "zod";
import { buildSystemPrompt } from "@/lib/ai/agents/implementator/prompt";
import { config } from "@/lib/config";

const pi = createPi({
  auth: "ai-gateway",
  thinkingLevel: "medium",
});

export const exerciseAgent = new HarnessAgent({
  callOptionsSchema: z.object({ slug: z.string() }),
  harness: pi,
  model: config.AI_IMPLEMENTATION_MODEL,
  permissionMode: "allow-all",
  prepareCall: ({ options, ...call }) => ({
    ...call,
    instructions: buildSystemPrompt(options.slug),
  }),
  sandboxConfig: {
    workDir: "neuro-exercises",
  },
});
