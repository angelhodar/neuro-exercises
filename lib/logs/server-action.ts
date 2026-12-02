import { useLogger as getRequestLogger, withEvlog } from "@/lib/logs/evlog";
import { appFailure, recordFailure } from "@/lib/logs/failures";
import type { AppError, PublicFailure } from "@/lib/logs/failures";

export function withEvlogServerAction<Args extends unknown[], T>(
  operation: string,
  failure: () => AppError,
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
