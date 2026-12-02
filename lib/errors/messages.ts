import type { AppErrorCode } from "@/lib/errors/catalog";

const errorMessages = {
  "auth.INVALID_CREDENTIALS":
    "No se pudo iniciar sesión. Comprueba tus credenciales e inténtalo de nuevo.",
  "auth.RATE_LIMITED":
    "Demasiados intentos. Espera un momento y vuelve a intentarlo.",
  "auth.SESSION_REQUIRED": "Inicia sesión para continuar.",
  "common.INTERNAL_ERROR": "Algo salió mal. Inténtalo de nuevo.",
  "exercise.DRAFT_CONFLICT":
    "El borrador cambió en otra pestaña. Recarga para continuar.",
  "exercise.DRAFT_NOT_FOUND": "No se encontró el borrador.",
  "exercise.INVALID_REFINEMENT_REQUEST": "La solicitud no es válida.",
  "exercise.REFINEMENT_FAILED":
    "No se pudo completar la revisión. Inténtalo de nuevo.",
  "exercise.REFINEMENT_TOO_LARGE": "La solicitud es demasiado grande.",
  "patient.CREATE_FAILED": "No se pudo crear el paciente. Inténtalo de nuevo.",
  "patient.INVALID_INPUT":
    "Revisa los datos del paciente e inténtalo de nuevo.",
} satisfies Record<AppErrorCode, string>;

export function getErrorMessage(
  code: unknown,
  fallback: AppErrorCode = "common.INTERNAL_ERROR"
) {
  if (typeof code === "string" && Object.hasOwn(errorMessages, code)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The own-key check establishes that this is a catalog code.
    return errorMessages[code as AppErrorCode];
  }
  return errorMessages[fallback];
}

export function readResponseErrorCode(body?: string): unknown {
  if (!body) {
    return;
  }
  try {
    const parsed: unknown = JSON.parse(body);
    if (
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      parsed.error &&
      typeof parsed.error === "object" &&
      "code" in parsed.error
    ) {
      return parsed.error.code;
    }
  } catch {
    // Framework or network failures may return a non-JSON response.
  }
}
