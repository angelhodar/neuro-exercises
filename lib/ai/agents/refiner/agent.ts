import { ToolLoopAgent } from "ai";
import type { InferAgentUIMessage } from "ai";
import { createAILogger, createEvlogIntegration } from "evlog/ai";
import { refinementInstructions } from "@/lib/ai/agents/refiner/prompt";
import { askUserQuestionTool } from "@/lib/ai/agents/refiner/tools/ask-user-question";
import { proposeExerciseBriefTool } from "@/lib/ai/agents/refiner/tools/propose-exercise-brief";
import { config } from "@/lib/config";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";

export const exerciseRefinementTools = {
  askUserQuestion: askUserQuestionTool,
  proposeExerciseBrief: proposeExerciseBriefTool,
};

export function createExerciseRefinementAgent() {
  const ai = createAILogger(getRequestLogger());
  return new ToolLoopAgent({
    instructions: refinementInstructions,
    model: ai.wrap(config.AI_REQUIREMENTS_MODEL),
    onError: () => {
      // The stream boundary records the failure without printing raw provider data.
    },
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
    telemetry: {
      integrations: [createEvlogIntegration(ai)],
      recordInputs: false,
      recordOutputs: false,
    },
    tools: exerciseRefinementTools,
  });
}

export type ExerciseRefinementMessage = InferAgentUIMessage<
  ReturnType<typeof createExerciseRefinementAgent>
>;
