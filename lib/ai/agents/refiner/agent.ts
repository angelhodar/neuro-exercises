import { ToolLoopAgent } from "ai";
import type { InferAgentUIMessage } from "ai";
import type { RequestLogger } from "evlog";
import { createAILogger, createEvlogIntegration } from "evlog/ai";
import { refinementInstructions } from "@/lib/ai/agents/refiner/prompt";
import { askUserQuestionTool } from "@/lib/ai/agents/refiner/tools/ask-user-question";
import { proposeExerciseBriefTool } from "@/lib/ai/agents/refiner/tools/propose-exercise-brief";
import { config } from "@/lib/config";

const settings = {
  instructions: refinementInstructions,
  model: config.AI_REQUIREMENTS_MODEL,
  providerOptions: {
    anthropic: {
      thinking: {
        // Redacted tool errors can change the prefix of a saved thinking block.
        blockBinding: { prefixMismatchBehavior: "drop_block" },
        display: "summarized",
        type: "adaptive",
      },
    },
  },
  tools: {
    askUserQuestion: askUserQuestionTool,
    proposeExerciseBrief: proposeExerciseBriefTool,
  },
} as const;

export const exerciseRefinementAgent = new ToolLoopAgent(settings);

export function createLoggedRefinementAgent(log: RequestLogger) {
  const ai = createAILogger(log);
  return new ToolLoopAgent({
    ...settings,
    model: ai.wrap(settings.model),
    onError: () => {
      // The stream boundary records the failure without printing raw provider data.
    },
    telemetry: {
      integrations: [createEvlogIntegration(ai)],
      recordInputs: false,
      recordOutputs: false,
    },
  });
}

export type ExerciseRefinementMessage = InferAgentUIMessage<
  typeof exerciseRefinementAgent
>;
