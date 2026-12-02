import { metric } from "@vercel/functions";
import { auditEnricher, auditRedactPreset } from "evlog";
import type { EnrichContext } from "evlog";
import { createFsDrain } from "evlog/fs";
import { createEvlog } from "evlog/next";
import { commonErrors } from "@/lib/errors/catalog";
import { getErrorStack, getStaticErrorMessage } from "@/lib/logs/error-details";

export const localDrain =
  process.env.NODE_ENV === "development" ? createFsDrain() : undefined;

const enrichAudit = auditEnricher({
  tenantId: ({ event }) =>
    typeof event.authorizedOrganizationId === "string"
      ? event.authorizedOrganizationId
      : undefined,
});

export const { withEvlog, useLogger: getRequestLogger } = createEvlog({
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

export { getRequestLogger as useLogger };

// Shared auth helpers run inside wrapped routes and actions and during dashboard
// rendering, where there is no evlog context and useLogger() would throw.
export function tryUseLogger() {
  try {
    return getRequestLogger();
  } catch {
    // Logging is optional here.
  }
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
      stack: getErrorStack(event.error),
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
