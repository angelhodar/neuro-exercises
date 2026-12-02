import {
  consumeStream,
  createAgentUIStreamResponse,
  validateUIMessages,
} from "ai";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { exerciseRefinementAgent } from "@/lib/ai/agents/refiner/agent";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import type { AuthUser } from "@/lib/auth/require-auth";
import { withAuth } from "@/lib/auth/with-auth";
import {
  findRequirementDraft,
  saveRequirementDraftResponse,
  saveRequirementDraftTurn,
} from "@/lib/exercises/requirement-drafts";

const MAX_REFINEMENT_PAYLOAD_LENGTH = 250_000;
const MAX_TEXT_PART_LENGTH = 5000;

async function refineExercise(
  request: NextRequest,
  { user }: { user: AuthUser }
) {
  let messages: ExerciseRefinementMessage[];
  let draftId: string;
  let revision: number;
  try {
    const body = z
      .object({
        draftId: z.uuid(),
        messages: z.array(z.unknown()),
        revision: z.number().int().min(0),
      })
      .parse(await request.json());
    ({ draftId, revision } = body);
    if (JSON.stringify(body.messages).length > MAX_REFINEMENT_PAYLOAD_LENGTH) {
      return new Response("Solicitud demasiado grande", { status: 413 });
    }
    messages = await validateUIMessages<ExerciseRefinementMessage>({
      messages: body.messages,
      tools: exerciseRefinementAgent.tools,
    });
  } catch {
    return new Response("Solicitud no válida", { status: 400 });
  }

  const hasInvalidContent = messages.some((message) =>
    message.parts.some(
      (part) =>
        part.type === "file" ||
        (part.type === "text" && part.text.length > MAX_TEXT_PART_LENGTH)
    )
  );
  if (hasInvalidContent) {
    return new Response("Contenido no válido", { status: 400 });
  }

  const draft = await findRequirementDraft(draftId, user.id);
  if (!draft) {
    return new Response("Borrador no encontrado", { status: 404 });
  }
  const saved = await saveRequirementDraftTurn({
    creatorId: user.id,
    id: draftId,
    messages,
    revision,
  });
  if (!saved) {
    return new Response(
      "El borrador cambió en otra pestaña. Recarga para continuar.",
      { status: 409 }
    );
  }
  const headers = { "x-draft-revision": String(saved.revision) };
  try {
    return await createAgentUIStreamResponse({
      abortSignal: request.signal,
      agent: exerciseRefinementAgent,
      consumeSseStream: consumeStream,
      headers,
      onError: () => "No se pudo completar la revisión.",
      onEnd: async ({ messages: completedMessages, isAborted, outcome }) => {
        if (isAborted || outcome.status !== "completed") {
          return;
        }
        await saveRequirementDraftResponse({
          creatorId: user.id,
          id: draftId,
          messages: await validateUIMessages<ExerciseRefinementMessage>({
            messages: completedMessages,
            tools: exerciseRefinementAgent.tools,
          }),
          revision: saved.revision,
        });
      },
      uiMessages: messages,
    });
  } catch (error) {
    console.error("Error refining exercise requirements:", error);
    return new Response(
      "No se pudo completar la revisión. Reintenta el borrador.",
      {
        headers,
        status: 500,
      }
    );
  }
}

export const POST = withAuth(refineExercise, {
  onAuthError: (error) =>
    new Response("No autorizado", { status: error.status }),
});
