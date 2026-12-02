import { findErrorDefinition } from "evlog/catalog";

const STACK_FRAME = /^\s*at .+$/gmu;

export function toErrorCause(error: unknown): Error | undefined {
  if (error === undefined || error instanceof Error) {
    return error;
  }
  return new Error("Non-Error value thrown", { cause: error });
}

export function getErrorStack(error: unknown) {
  if (
    typeof error !== "object" ||
    error === null ||
    !("stack" in error) ||
    typeof error.stack !== "string"
  ) {
    return;
  }
  let { stack } = error;
  if (
    "message" in error &&
    typeof error.message === "string" &&
    error.message
  ) {
    // Strip the entire header before matching frames, even for multiline messages.
    const header = `${"name" in error ? String(error.name) : "Error"}: ${error.message}`;
    if (stack.startsWith(header)) {
      stack = stack.slice(header.length);
    }
  }
  return stack
    .match(STACK_FRAME)
    ?.map((frame) => frame.trim())
    .join("\n");
}

export function getStaticErrorMessage(code: unknown) {
  const message =
    typeof code === "string" ? findErrorDefinition(code)?.message : undefined;
  return typeof message === "string" ? message : undefined;
}

export function summarizeCause(cause: unknown) {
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
