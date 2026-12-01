import { ToolLoopAgent } from "ai";
import type { InferAgentUIMessage } from "ai";
import { config } from "@/lib/config";
import { refinementInstructions } from "./prompt";
import { askUserQuestionTool } from "./tools/ask-user-question";
import { proposeExerciseBriefTool } from "./tools/propose-exercise-brief";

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
