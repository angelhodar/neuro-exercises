import {
  convertToModelMessages,
  isStepCount,
  ToolLoopAgent,
  validateUIMessages,
} from "ai";
import type { InferAgentUIMessage } from "ai";
import { createAILogger, createEvlogIntegration } from "evlog/ai";
import { refinementInstructions } from "@/lib/ai/agents/refiner/prompt";
import { askUserQuestionTool } from "@/lib/ai/agents/refiner/tools/ask-user-question";
import { proposeExerciseBriefTool } from "@/lib/ai/agents/refiner/tools/propose-exercise-brief";
import { config } from "@/lib/config";
import { isFixtureUser } from "@/lib/e2e/access";
import { exerciseErrors } from "@/lib/errors/catalog";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";

export const exerciseRefinementTools = {
  askUserQuestion: askUserQuestionTool,
  proposeExerciseBrief: proposeExerciseBriefTool,
};

function createExerciseRefinementAgent() {
  const ai = createAILogger(getRequestLogger());
  return new ToolLoopAgent({
    instructions: refinementInstructions,
    model: ai.wrap(config.AI_REQUIREMENTS_MODEL),
    stopWhen: isStepCount(1),
    onError: () => {
      // The server action records a sanitized failure.
    },
    providerOptions: {
      anthropic: {
        effort: "low",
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

export async function generateRefinement(
  messages: ExerciseRefinementMessage[],
  creatorId: string,
  revision: number
) {
  if (isFixtureUser(creatorId)) {
    const { fixtureResponse } = await import("@/lib/e2e/refinement");
    return fixtureResponse(messages, revision);
  }
  const history = await validateUIMessages<ExerciseRefinementMessage>({
    messages,
    tools: exerciseRefinementTools,
  });
  const { finalStep } = await createExerciseRefinementAgent().generate({
    prompt: await convertToModelMessages(history, {
      tools: exerciseRefinementTools,
    }),
  });
  if (
    finalStep.toolCalls.length !== 1 ||
    !["stop", "tool-calls"].includes(finalStep.finishReason)
  ) {
    throw exerciseErrors.REFINEMENT_FAILED();
  }
  // Keep the same durable format as existing drafts, including provider
  // signatures needed when replaying a tool call on the next turn.
  const parts: ExerciseRefinementMessage["parts"] = [];
  for (const part of finalStep.content) {
    if (part.type === "reasoning" || part.type === "text") {
      parts.push({
        type: part.type,
        text: part.text,
        providerMetadata: part.providerMetadata,
      });
    } else if (part.type === "tool-call") {
      if (part.dynamic || part.providerExecuted) {
        throw exerciseErrors.REFINEMENT_FAILED();
      }
      const call = {
        state: "input-available" as const,
        toolCallId: part.toolCallId,
        callProviderMetadata: part.providerMetadata,
      };
      parts.push(
        part.toolName === "askUserQuestion"
          ? { ...call, type: "tool-askUserQuestion", input: part.input }
          : { ...call, type: "tool-proposeExerciseBrief", input: part.input }
      );
    }
  }
  return {
    id: crypto.randomUUID(),
    role: "assistant",
    parts,
  } satisfies ExerciseRefinementMessage;
}
