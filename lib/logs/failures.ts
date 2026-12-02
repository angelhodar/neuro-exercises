import { isAPIError } from "better-auth/api";
import type { EvlogError, RequestLogger } from "evlog";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { AuthError } from "@/lib/auth/auth-error";
import type { AppErrorCode } from "@/lib/errors/catalog";
import {
  authErrors,
  commonErrors,
  exerciseErrors,
  fixtureErrors,
  mediaErrors,
  organizationErrors,
  patientErrors,
  reuseErrors,
  reviewErrors,
} from "@/lib/errors/catalog";
import {
  getErrorStack,
  getStaticErrorMessage,
  summarizeCause,
  toErrorCause,
} from "@/lib/logs/error-details";
import { useLogger as getRequestLogger } from "@/lib/logs/evlog";

export type AppError = EvlogError & { code: AppErrorCode };

export interface PublicFailure {
  error: { code: AppErrorCode; requestId: string };
  ok: false;
}

const appCatalogs = [
  authErrors,
  commonErrors,
  exerciseErrors,
  fixtureErrors,
  mediaErrors,
  organizationErrors,
  patientErrors,
  reuseErrors,
  reviewErrors,
];

function isAppError(error: unknown): error is AppError {
  return appCatalogs.some((catalog) => catalog.is(error));
}

export function appFailure(
  error: unknown,
  fallback: (options?: { cause?: Error }) => AppError
) {
  unstable_rethrow(error);
  if (error instanceof AuthError) {
    return error.status === 401
      ? authErrors.SESSION_REQUIRED({ cause: error })
      : authErrors.FORBIDDEN({ cause: error });
  }
  if (isAPIError(error)) {
    switch (error.statusCode) {
      case 401: {
        return authErrors.SESSION_REQUIRED({ cause: error });
      }
      case 403: {
        return authErrors.FORBIDDEN({ cause: error });
      }
      case 429: {
        return authErrors.RATE_LIMITED({ cause: error });
      }
      default: {
        break;
      }
    }
  }
  if (error instanceof ZodError) {
    return commonErrors.INVALID_INPUT({ cause: error });
  }
  return isAppError(error) ? error : fallback({ cause: toErrorCause(error) });
}

// Stream callbacks and Next's request error hook can supply a logger directly.
export function recordFailure(
  error: AppError,
  log: RequestLogger = getRequestLogger()
): PublicFailure {
  const { error: previousError, requestId } = log.getContext();
  log.set({
    errorCode: error.code,
    outcome: error.status >= 500 ? "failed" : "rejected",
  });
  const cause = summarizeCause(error.cause);
  if (cause) {
    log.set({ errorCause: cause });
  }
  if (error.status >= 500) {
    log.setLevel("error");
    log.set({
      error: {
        message:
          getStaticErrorMessage(error.code) ?? "Unhandled application failure",
        stack:
          getErrorStack(error.cause) ??
          getErrorStack(previousError) ??
          getErrorStack(error),
      },
    });
  }
  return {
    error: { code: error.code, requestId: String(requestId) },
    ok: false,
  };
}
