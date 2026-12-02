import type { ErrorCode } from "evlog";
import { defineErrorCatalog } from "evlog/catalog";

export const commonErrors = defineErrorCatalog("common", {
  INTERNAL_ERROR: { message: "Unhandled application failure", status: 500 },
});

export const authErrors = defineErrorCatalog("auth", {
  INVALID_CREDENTIALS: { message: "Invalid sign-in credentials", status: 401 },
  RATE_LIMITED: { message: "Auth request rate limited", status: 429 },
  SESSION_REQUIRED: { message: "Verified session required", status: 401 },
});

export const exerciseErrors = defineErrorCatalog("exercise", {
  DRAFT_CONFLICT: { message: "Draft revision conflict", status: 409 },
  DRAFT_NOT_FOUND: { message: "Draft unavailable to this user", status: 404 },
  INVALID_REFINEMENT_REQUEST: {
    message: "Invalid refinement request",
    status: 400,
  },
  REFINEMENT_FAILED: {
    message: "Could not complete the refinement turn",
    status: 500,
  },
  REFINEMENT_TOO_LARGE: {
    message: "Refinement payload exceeds its limit",
    status: 413,
  },
});

export const patientErrors = defineErrorCatalog("patient", {
  CREATE_FAILED: { message: "Could not create patient", status: 500 },
  INVALID_INPUT: { message: "Invalid patient input", status: 400 },
});

declare module "evlog" {
  interface RegisteredErrorCatalogs {
    auth: typeof authErrors;
    common: typeof commonErrors;
    exercise: typeof exerciseErrors;
    patient: typeof patientErrors;
  }
}

export type AppErrorCode = ErrorCode;
