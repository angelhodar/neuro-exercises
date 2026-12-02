import { metric } from "@vercel/functions";
import { isAPIError } from "better-auth/api";
import { auditEnricher, auditRedactPreset, createRequestLogger } from "evlog";
import type { EnrichContext, EvlogError, RequestLogger } from "evlog";
import { findErrorDefinition } from "evlog/catalog";
import { createFsDrain } from "evlog/fs";
import { createEvlog } from "evlog/next";
import type { Instrumentation } from "next";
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

function getStaticErrorMessage(code: unknown) {
  const message =
    typeof code === "string" ? findErrorDefinition(code)?.message : undefined;
  return typeof message === "string" ? message : undefined;
}

function enrichEvent({ event }: EnrichContext) {
  if (event.source === "server-action") {
    // evlog has no HTTP response at this boundary.
    delete event.method;
    delete event.path;
    delete event.status;
  }

  if (typeof event.httpStatus === "number") {
    // evlog can derive a new status from an error after headers have been sent.
    event.status = event.httpStatus;
    delete event.httpStatus;
  }

  if (event.error) {
    // A transport failure can bypass the app error handlers with a raw I/O error.
    event.error = {
      message:
        getStaticErrorMessage(event.errorCode) ?? "Unhandled transport failure",
    };
    event.errorCode ??= commonErrors.INTERNAL_ERROR.code;
    if (event.outcome !== "cancelled" && event.outcome !== "timed_out") {
      event.outcome = "failed";
    }
  }

  const { durationMs, operation, status } = event;
  if (!event.outcome) {
    event.outcome = "completed";
    if (typeof status === "number" && status >= 400) {
      event.outcome = status >= 500 ? "failed" : "rejected";
    }
  }

  const { outcome } = event;
  if (typeof operation === "string" && typeof outcome === "string") {
    const tags = { operation, outcome };
    metric("app.operation.count", 1, tags);
    if (durationMs !== undefined) {
      metric("app.operation.duration_ms", durationMs, tags);
    }
  }
}

const localDrain =
  process.env.NODE_ENV === "development" ? createFsDrain() : undefined;

const enrichAudit = auditEnricher({
  tenantId: ({ event }) =>
    typeof event.authorizedOrganizationId === "string"
      ? event.authorizedOrganizationId
      : undefined,
});

const { withEvlog, useLogger: getRequestLogger } = createEvlog({
  drain: localDrain,
  enrich: async (context) => {
    enrichEvent(context);
    await enrichAudit(context);
  },
  env: { environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV },
  pretty: process.env.NODE_ENV === "development",
  redact: {
    paths: [...(auditRedactPreset.paths ?? []), "ai.error", "ai.tools.*.error"],
  },
  service: "neurogranada",
  silent: process.env.NODE_ENV === "test",
});

interface PublicFailure {
  error: { code: AppErrorCode; requestId: string };
  ok: false;
}

export { getRequestLogger as useLogger };

export function tryUseLogger() {
  try {
    return getRequestLogger();
  } catch {
    // Shared helpers can also run outside any evlog boundary.
  }
}

export function toErrorCause(error: unknown): Error | undefined {
  if (error === undefined || error instanceof Error) {
    return error;
  }
  return new Error("Non-Error value thrown", { cause: error });
}

function summarizeCause(cause: unknown) {
  if (!(cause instanceof Error)) {
    return;
  }
  // Provider errors can contain credentials and request bodies. Keep only
  // allowlisted details from the chain, even if a cause points back to itself.
  let current = cause;
  for (let depth = 0; depth < 4; depth += 1) {
    if ("response" in current && current.response instanceof Response) {
      return { status: current.response.status, type: "upstream_http" };
    }
    if (!(current.cause instanceof Error)) {
      break;
    }
    current = current.cause;
  }
  return { type: current instanceof TypeError ? "TypeError" : "Error" };
}

export function appFailure(
  error: unknown,
  fallback: (options?: { cause?: Error }) => EvlogError & { code: AppErrorCode }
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
  if (
    authErrors.is(error) ||
    exerciseErrors.is(error) ||
    commonErrors.is(error) ||
    fixtureErrors.is(error) ||
    mediaErrors.is(error) ||
    organizationErrors.is(error) ||
    patientErrors.is(error) ||
    reuseErrors.is(error) ||
    reviewErrors.is(error)
  ) {
    return error;
  }
  return fallback({ cause: toErrorCause(error) });
}

export function recordFailure(
  error: EvlogError & { code: AppErrorCode },
  log: RequestLogger = getRequestLogger()
): PublicFailure {
  log.set({
    errorCode: error.code,
    outcome: error.status >= 500 ? "failed" : "rejected",
  });
  const cause = summarizeCause(error.cause);
  if (cause) {
    log.set({ errorCause: cause });
  }
  if (error.status >= 500) {
    log.error(
      getStaticErrorMessage(error.code) ?? "Unhandled application failure"
    );
  }
  return {
    error: { code: error.code, requestId: String(log.getContext().requestId) },
    ok: false,
  };
}

export function errorResponse(
  log: RequestLogger,
  error: EvlogError & { code: AppErrorCode },
  headers?: HeadersInit
) {
  const failure = recordFailure(error, log);
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "private, no-store");
  return Response.json(
    { error: failure.error },
    { headers: responseHeaders, status: error.status }
  );
}

// Give evlog a route template and a generated ID. The real Request stays with
// the handler, so no client-supplied IDs, headers, query strings, or tokens are logged.
const runRoute = withEvlog(
  async (
    _metadata: Request,
    operation: string,
    handler: (log: RequestLogger) => Promise<Response>
  ) => {
    const log = getRequestLogger();
    log.set({ operation, source: "http" });
    try {
      const response = await handler(log);
      log.set({ httpStatus: response.status });
      return response;
    } catch (error) {
      return errorResponse(log, appFailure(error, commonErrors.INTERNAL_ERROR));
    }
  }
);

export function withAppRoute<T extends Request, Args extends unknown[]>(
  path: string,
  operation: string,
  handler: (request: T, log: RequestLogger, ...args: Args) => Promise<Response>
) {
  return (request: T, ...args: Args) =>
    runRoute(
      new Request(new URL(path, "http://localhost"), {
        method: request.method,
      }),
      operation,
      (log) => handler(request, log, ...args)
    );
}

export function withEvlogServerAction<Args extends unknown[], T>(
  operation: string,
  failure: () => EvlogError & { code: AppErrorCode },
  handler: (...args: Args) => Promise<T>
): (...args: Args) => Promise<T | PublicFailure> {
  const run = withEvlog(async (args: Args) => {
    getRequestLogger().set({ operation, source: "server-action" });
    try {
      return await handler(...args);
    } catch (error) {
      return recordFailure(appFailure(error, failure));
    }
  });

  // Keep the action's arguments separate from evlog's HTTP request detection.
  return async (...args: Args) => await run(args);
}

export const reportRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context
) => {
  // The framework hook may run outside of Next's `after()` request scope.
  const log = createRequestLogger({
    method: request.method,
    path: context.routePath,
    requestId: crypto.randomUUID(),
  });
  log.set({
    operation: "next.request_error",
    source: context.routeType,
    status: 500,
  });
  recordFailure(
    commonErrors.INTERNAL_ERROR({ cause: toErrorCause(error) }),
    log
  );
  const event = log.emit();
  if (event) {
    await localDrain?.({ event });
  }
};
