import { ToolLoopAgent } from "ai";
import type { InferAgentUIMessage } from "ai";
import { refinementInstructions } from "@/lib/ai/agents/refiner/prompt";
import { askUserQuestionTool } from "@/lib/ai/agents/refiner/tools/ask-user-question";
import { proposeExerciseBriefTool } from "@/lib/ai/agents/refiner/tools/propose-exercise-brief";
import { config } from "@/lib/config";

export const exerciseRefinementAgent = new ToolLoopAgent({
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
});

export type ExerciseRefinementMessage = InferAgentUIMessage<
  typeof exerciseRefinementAgent
>;
