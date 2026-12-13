import type { ChatStatus } from "ai";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import {
  getDraftStep,
  getLatestBriefInMessage,
} from "@/lib/ai/agents/refiner/brief-approval";

const requirementsStatus = {
  creating: "Creando el ejercicio con esta especificación.",
  generating: "Actualizando los requisitos...",
  question: "Responde a las preguntas pendientes antes de crear el ejercicio.",
  interrupted: "Continúa la revisión para completar la propuesta.",
  error: "Reintenta la revisión para completar la propuesta.",
  conflict: undefined,
  missing: undefined,
  proposal: undefined,
};

function getDisplayBrief(messages: ExerciseRefinementMessage[]) {
  for (const message of messages.toReversed()) {
    const brief = getLatestBriefInMessage(message);
    if (brief) {
      return brief;
    }
  }
}

export function getRefinementState({
  messages,
  status,
  creating,
  hasError,
  conflict = false,
  missing = false,
}: {
  messages: ExerciseRefinementMessage[];
  status: ChatStatus;
  creating: boolean;
  hasError: boolean;
  conflict?: boolean;
  missing?: boolean;
}) {
  const busy = status === "submitted" || status === "streaming";
  const step = getDraftStep(messages);
  const phase = (): keyof typeof requirementsStatus => {
    if (missing) {
      return "missing";
    }
    if (conflict) {
      return "conflict";
    }
    if (creating) {
      return "creating";
    }
    if (busy) {
      return "generating";
    }
    if (hasError || status === "error") {
      return "error";
    }
    return step.type;
  };
  const type = phase();
  return {
    type,
    busy,
    canUseBrief: type === "proposal",
    questionId:
      type === "question" && step.type === "question"
        ? step.question.toolCallId
        : undefined,
    displayBrief: getDisplayBrief(messages),
    requirementsStatus: requirementsStatus[type],
  };
}
