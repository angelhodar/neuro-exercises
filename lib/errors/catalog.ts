import type { ErrorCode } from "evlog";
import { defineErrorCatalog } from "evlog/catalog";

export const commonErrors = defineErrorCatalog("common", {
  INVALID_INPUT: { message: "Invalid input", status: 400 },
  INTERNAL_ERROR: { message: "Unhandled application failure", status: 500 },
});

export const authErrors = defineErrorCatalog("auth", {
  ACCOUNT_CREATE_FAILED: {
    message: "Account provisioning failed",
    status: 500,
  },
  FORBIDDEN: { message: "Permission denied", status: 403 },
  INVALID_CREDENTIALS: { message: "Invalid sign-in credentials", status: 401 },
  RATE_LIMITED: { message: "Auth request rate limited", status: 429 },
  SESSION_REQUIRED: { message: "Verified session required", status: 401 },
});

export const organizationErrors = defineErrorCatalog("organization", {
  MEMBER_CHANGE_FAILED: {
    message: "Organization membership change failed",
    status: 500,
  },
  MEMBER_NOT_FOUND: { message: "Organization member not found", status: 404 },
  SAVE_FAILED: { message: "Organization change failed", status: 500 },
  USER_NOT_FOUND: {
    message: "User unavailable for organization membership",
    status: 404,
  },
});

export const exerciseErrors = defineErrorCatalog("exercise", {
  CHECKPOINT_NOT_FOUND: {
    message: "Completed checkpoint not found",
    status: 404,
  },
  CREATE_FAILED: { message: "Could not create exercise", status: 500 },
  DRAFT_CONFLICT: { message: "Draft revision conflict", status: 409 },
  DRAFT_NOT_FOUND: { message: "Draft unavailable to this user", status: 404 },
  DRAFT_NOT_READY: { message: "Draft has no approved brief", status: 409 },
  GENERATION_BUSY: {
    message: "Exercise generation already running",
    status: 409,
  },
  GENERATION_CANCELLED: {
    message: "Exercise generation cancelled",
    status: 409,
  },
  GENERATION_FAILED: { message: "Exercise generation failed", status: 500 },
  GENERATION_MISSING: {
    message: "Exercise has no generation to process",
    status: 400,
  },
  INVALID_GENERATION_REQUEST: {
    message: "Invalid generation request",
    status: 400,
  },
  INVALID_REFINEMENT_REQUEST: {
    message: "Invalid refinement request",
    status: 400,
  },
  NOT_FOUND: { message: "Exercise not found", status: 404 },
  PREVIEW_FAILED: {
    message: "Could not initialize exercise preview",
    status: 500,
  },
  REGISTER_FAILED: { message: "Could not register exercise", status: 500 },
  SNAPSHOT_LOOKUP_FAILED: {
    message: "Could not list exercise base snapshots",
    status: 503,
  },
  UPDATE_FAILED: { message: "Could not update exercise", status: 500 },
  WORKSPACE_UNAVAILABLE: {
    message: "Exercise workspace unavailable",
    status: 503,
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

export const reviewErrors = defineErrorCatalog("review", {
  ARTIFACT_UNAVAILABLE: { message: "Review evidence unavailable", status: 503 },
  BUSY: { message: "Functional review already running", status: 409 },
  FAILED: { message: "Functional review failed", status: 500 },
  INVALID_REQUEST: { message: "Expected application/json", status: 415 },
  MISSING_BRIEF: { message: "Checkpoint has no approved brief", status: 422 },
  NOT_CONFIGURED: { message: "Functional review not configured", status: 503 },
  NOT_FOUND: {
    message: "Review resource unavailable to this user",
    status: 404,
  },
});

export const mediaErrors = defineErrorCatalog("media", {
  OPERATION_FAILED: { message: "Media operation failed", status: 500 },
  SEARCH_FAILED: { message: "Media search failed", status: 500 },
  UPLOAD_REJECTED: { message: "Upload request rejected", status: 400 },
});

export const reuseErrors = defineErrorCatalog("reuse", {
  LINK_NOT_FOUND: {
    message: "Exercise link unavailable to this user",
    status: 404,
  },
  SAVE_FAILED: { message: "Could not save exercise data", status: 500 },
});

export const fixtureErrors = defineErrorCatalog("fixture", {
  NOT_AVAILABLE: { message: "Test fixtures are not available", status: 404 },
  SETUP_FAILED: { message: "Could not prepare test fixtures", status: 409 },
  UNAUTHORIZED: { message: "Test fixture authorization failed", status: 401 },
});

export const patientErrors = defineErrorCatalog("patient", {
  CREATE_FAILED: { message: "Could not create patient", status: 500 },
  INVALID_INPUT: { message: "Invalid patient input", status: 400 },
  NOT_FOUND: { message: "Patient unavailable to this user", status: 404 },
  SAVE_FAILED: { message: "Could not save patient record", status: 500 },
  SESSION_NOT_FOUND: {
    message: "Patient session unavailable to this user",
    status: 404,
  },
  TEST_NOT_FOUND: {
    message: "Patient test unavailable to this user",
    status: 404,
  },
});

declare module "evlog" {
  interface RegisteredErrorCatalogs {
    auth: typeof authErrors;
    common: typeof commonErrors;
    exercise: typeof exerciseErrors;
    fixture: typeof fixtureErrors;
    media: typeof mediaErrors;
    organization: typeof organizationErrors;
    patient: typeof patientErrors;
    review: typeof reviewErrors;
    reuse: typeof reuseErrors;
  }
}

export type AppErrorCode = ErrorCode;
