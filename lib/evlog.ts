import { metric } from "@vercel/functions";
import { createRequestLogger } from "evlog";
import type { EnrichContext, EvlogError, RequestLogger } from "evlog";
import { findErrorDefinition } from "evlog/catalog";
import { createFsDrain } from "evlog/fs";
import { createEvlog } from "evlog/next";
import type { Instrumentation } from "next";
import { unstable_rethrow } from "next/navigation";
import type { AppErrorCode } from "@/lib/errors/catalog";
import { commonErrors } from "@/lib/errors/catalog";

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
    const definition =
      typeof event.errorCode === "string"
        ? findErrorDefinition(event.errorCode)
        : undefined;
    event.error = {
      message: definition?.message ?? "Unhandled transport failure",
    };
    event.errorCode ??= commonErrors.INTERNAL_ERROR.code;
    if (event.outcome !== "cancelled") {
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

const { withEvlog, useLogger } = createEvlog({
  drain: localDrain,
  enrich: enrichEvent,
  env: { environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV },
  pretty: process.env.NODE_ENV === "development",
  redact: {
    paths: ["ai.error", "ai.tools.*.error"],
  },
  service: "neurogranada",
  silent: process.env.NODE_ENV === "test",
});

interface PublicFailure {
  error: { code: AppErrorCode; requestId: string };
  ok: false;
}

export function recordFailure(
  log: RequestLogger,
  error: EvlogError & { code: AppErrorCode }
): PublicFailure {
  log.set({
    errorCode: error.code,
    outcome: error.status >= 500 ? "failed" : "rejected",
  });
  if (error.status >= 500) {
    // Catalog errors here contain only static diagnostics and a local stack.
    log.error(error);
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
  const failure = recordFailure(log, error);
  return Response.json(
    { error: failure.error },
    { headers, status: error.status }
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
    const log = useLogger();
    log.set({ operation, source: "http" });
    try {
      const response = await handler(log);
      log.set({ httpStatus: response.status });
      return response;
    } catch (error) {
      unstable_rethrow(error);
      return errorResponse(log, commonErrors.INTERNAL_ERROR());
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

const runAction = withEvlog(
  async <T>(
    operation: string,
    failure: () => EvlogError & { code: AppErrorCode },
    handler: (log: RequestLogger) => Promise<T>
  ) => {
    const log = useLogger();
    log.set({ operation, source: "server-action" });
    try {
      return await handler(log);
    } catch (error) {
      unstable_rethrow(error);
      return recordFailure(log, failure());
    }
  }
);

export function runServerAction<T>(
  operation: string,
  failure: () => EvlogError & { code: AppErrorCode },
  handler: (log: RequestLogger) => Promise<T>
): Promise<T | PublicFailure> {
  return runAction(operation, failure, handler);
}

export const reportRequestError: Instrumentation.onRequestError = async (
  _error,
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
  recordFailure(log, commonErrors.INTERNAL_ERROR());
  const event = log.emit();
  if (event) {
    await localDrain?.({ event });
  }
};
