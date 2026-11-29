import { ToolLoopAgent } from "ai";
import type { InferAgentUIMessage } from "ai";
import { refinementModel } from "@/lib/ai/refinement/model";
import { refinementInstructions } from "./prompt";
import { askUserQuestionTool, proposeExerciseBriefTool } from "./tools";

export const exerciseRefinementAgent = new ToolLoopAgent({
  instructions: refinementInstructions,
  model: refinementModel,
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
