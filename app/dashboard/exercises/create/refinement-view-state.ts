import type { ChatStatus } from "ai";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import {
  getBriefApproval,
  getLatestBriefInMessage,
} from "@/lib/ai/agents/refiner/brief-approval";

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
}: {
  messages: ExerciseRefinementMessage[];
  status: ChatStatus;
  creating: boolean;
  hasError: boolean;
}) {
  const { approvableBrief, hasPendingQuestion } = getBriefApproval(messages);
  return {
    approvableBrief,
    canUseBrief:
      Boolean(approvableBrief) && status === "ready" && !creating && !hasError,
    displayBrief: getDisplayBrief(messages),
    hasPendingQuestion,
  };
}

export function getRequirementsStatus({
  creating,
  busy,
  hasPendingQuestion,
  canUseBrief,
}: {
  creating: boolean;
  busy: boolean;
  hasPendingQuestion: boolean;
  canUseBrief: boolean;
}) {
  if (creating) {
    return "Creando el ejercicio con esta especificación.";
  }
  if (busy) {
    return "Actualizando los requisitos...";
  }
  if (hasPendingQuestion) {
    return "Responde a las preguntas pendientes antes de crear el ejercicio.";
  }
  if (!canUseBrief) {
    return "Reintenta la revisión para completar la propuesta.";
  }
}
