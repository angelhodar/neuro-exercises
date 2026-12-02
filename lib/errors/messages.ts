import type { AppErrorCode } from "@/lib/errors/catalog";

const errorMessages = {
  "auth.ACCOUNT_CREATE_FAILED":
    "No se pudo crear el usuario. Inténtalo de nuevo.",
  "auth.FORBIDDEN": "No tienes permisos para realizar esta acción.",
  "auth.INVALID_CREDENTIALS":
    "No se pudo iniciar sesión. Comprueba tus credenciales e inténtalo de nuevo.",
  "auth.RATE_LIMITED":
    "Demasiados intentos. Espera un momento y vuelve a intentarlo.",
  "auth.SESSION_REQUIRED": "Inicia sesión para continuar.",
  "common.INTERNAL_ERROR": "Algo salió mal. Inténtalo de nuevo.",
  "common.INVALID_INPUT": "Revisa los datos e inténtalo de nuevo.",
  "exercise.CHECKPOINT_NOT_FOUND":
    "No se encontró una versión completa del ejercicio.",
  "exercise.CREATE_FAILED":
    "No se pudo preparar el ejercicio. Inténtalo de nuevo.",
  "exercise.DRAFT_CONFLICT":
    "El borrador cambió en otra pestaña. Recarga para continuar.",
  "exercise.DRAFT_NOT_FOUND": "No se encontró el borrador.",
  "exercise.DRAFT_NOT_READY":
    "El borrador todavía no está listo. Revisa la propuesta.",
  "exercise.GENERATION_BUSY": "Ya hay una generación en curso.",
  "exercise.GENERATION_CANCELLED": "Se canceló la generación.",
  "exercise.GENERATION_FAILED":
    "No se pudo completar la generación. Inténtalo de nuevo.",
  "exercise.GENERATION_MISSING": "No hay una generación para este ejercicio.",
  "exercise.INVALID_GENERATION_REQUEST":
    "La solicitud de generación no es válida.",
  "exercise.INVALID_REFINEMENT_REQUEST": "La solicitud no es válida.",
  "exercise.NOT_FOUND": "No se encontró el ejercicio.",
  "exercise.PREVIEW_FAILED": "No se pudo iniciar la previsualización.",
  "exercise.REGISTER_FAILED": "No se pudo registrar el ejercicio.",
  "exercise.SNAPSHOT_LOOKUP_FAILED":
    "No se pudo consultar la imagen base del ejercicio. Inténtalo de nuevo.",
  "exercise.UPDATE_FAILED": "No se pudo actualizar el ejercicio.",
  "exercise.REFINEMENT_FAILED":
    "No se pudo completar la revisión. Inténtalo de nuevo.",
  "exercise.REFINEMENT_TOO_LARGE": "La solicitud es demasiado grande.",
  "exercise.WORKSPACE_UNAVAILABLE":
    "El espacio de trabajo no está disponible. Si el problema continúa, contacta con el administrador.",
  "fixture.SETUP_FAILED": "No se pudieron preparar los datos de prueba.",
  "fixture.NOT_AVAILABLE": "Los datos de prueba no están disponibles.",
  "fixture.UNAUTHORIZED":
    "No se pudo autorizar la preparación de datos de prueba.",
  "media.SEARCH_FAILED": "No se pudieron buscar medios.",
  "media.OPERATION_FAILED": "No se pudo completar la operación de medios.",
  "media.UPLOAD_REJECTED": "No se pudo procesar la subida.",
  "organization.MEMBER_CHANGE_FAILED":
    "No se pudo cambiar la membresía. Inténtalo de nuevo.",
  "organization.MEMBER_NOT_FOUND": "No se encontró el miembro.",
  "organization.SAVE_FAILED":
    "No se pudo guardar el cambio en la organización.",
  "organization.USER_NOT_FOUND": "No se encontró un usuario con ese correo.",
  "patient.CREATE_FAILED": "No se pudo crear el paciente. Inténtalo de nuevo.",
  "patient.INVALID_INPUT":
    "Revisa los datos del paciente e inténtalo de nuevo.",
  "patient.NOT_FOUND": "No se encontró el paciente.",
  "patient.SAVE_FAILED": "No se pudo guardar el cambio. Inténtalo de nuevo.",
  "patient.SESSION_NOT_FOUND": "No se encontró la sesión.",
  "patient.TEST_NOT_FOUND": "No se encontró la prueba.",
  "review.ARTIFACT_UNAVAILABLE": "No se pudo cargar la captura.",
  "review.BUSY": "Ya hay una revisión en curso para esta versión.",
  "review.FAILED": "No se pudo completar la revisión funcional.",
  "review.INVALID_REQUEST": "La solicitud de revisión no es válida.",
  "review.MISSING_BRIEF": "Esta versión no tiene un brief acordado.",
  "review.NOT_CONFIGURED": "La revisión funcional no está configurada.",
  "review.NOT_FOUND": "No se encontró la revisión o la versión solicitada.",
  "reuse.LINK_NOT_FOUND": "No se encontró el enlace.",
  "reuse.SAVE_FAILED": "No se pudo guardar el cambio. Inténtalo de nuevo.",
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

export function readResponseErrorCode(body?: string): string | undefined {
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
      return typeof parsed.error.code === "string"
        ? parsed.error.code
        : undefined;
    }
  } catch {
    // Framework or network failures may return a non-JSON response.
  }
}
