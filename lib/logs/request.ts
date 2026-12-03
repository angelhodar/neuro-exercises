import { createRequestLogger } from "evlog";
import type { Instrumentation } from "next";
import { commonErrors } from "@/lib/errors/catalog";
import { toErrorCause } from "@/lib/logs/error-details";
import {
  localDrain,
  useLogger as getRequestLogger,
  withEvlog,
} from "@/lib/logs/evlog";
import { appFailure, recordFailure } from "@/lib/logs/failures";
import type { AppError } from "@/lib/logs/failures";

const SHARE_PATH = /^\/s\/.+/u;
const PASSWORD_RESET_PATH = /^\/api\/auth\/reset-password\/.+/iu;

function getLogPath(url: string) {
  const { pathname } = new URL(url, "http://localhost");
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return "/[redacted]";
  }
  if (SHARE_PATH.test(decodedPath)) {
    return "/s/[token]";
  }
  if (PASSWORD_RESET_PATH.test(decodedPath)) {
    return "/api/auth/reset-password/[token]";
  }
  return pathname;
}

export function errorResponse(error: AppError, headers?: HeadersInit) {
  const failure = recordFailure(error);
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "private, no-store");
  return Response.json(
    { error: failure.error },
    { headers: responseHeaders, status: error.status }
  );
}

type RouteHandler<T extends Request, Args extends unknown[]> = (
  request: T,
  ...args: Args
) => Promise<Response>;

export function withAppRoute<T extends Request, Args extends unknown[]>(
  operation: string,
  ...options:
    | [handler: RouteHandler<T, Args>]
    | [failure: () => AppError, handler: RouteHandler<T, Args>]
) {
  const [failure, handler] =
    options.length === 2 ? options : [commonErrors.INTERNAL_ERROR, options[0]];
  const run = withEvlog(
    async (_metadata: Request, request: T, ...args: Args) => {
      const log = getRequestLogger();
      log.set({ operation, source: "http" });
      try {
        const response = await handler(request, ...args);
        log.set({ httpStatus: response.status });
        return response;
      } catch (error) {
        return errorResponse(appFailure(error, failure));
      }
    }
  );

  // The adapter reads only the method and sanitized pathname, and creates its own ID.
  return (request: T, ...args: Args) =>
    run(
      new Request(`http://localhost${getLogPath(request.url)}`, {
        method: request.method,
      }),
      request,
      ...args
    );
}

export const reportRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context
) => {
  // The framework hook may run outside of Next's `after()` request scope.
  const log = createRequestLogger({
    method: request.method,
    path: getLogPath(request.path),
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
