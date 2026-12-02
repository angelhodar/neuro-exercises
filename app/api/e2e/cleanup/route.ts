import { authorizeE2E, e2eResponse } from "@/lib/e2e/access";
import { e2eRunSchema } from "@/lib/e2e/fixtures";
import { commonErrors } from "@/lib/errors/catalog";
import { errorResponse, withAppRoute } from "@/lib/logs/evlog";

export const DELETE = withAppRoute(
  "/api/e2e/cleanup",
  "fixtures.cleanup",
  async (request, log) => {
    const access = authorizeE2E(request);
    const input = e2eRunSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!input.success) {
      return errorResponse(log, commonErrors.INVALID_INPUT());
    }
    const { runId } = input.data;
    const { cleanupE2ERun } = await import("@/lib/e2e/repository");
    await cleanupE2ERun(runId, access.namespace, access.token);
    return e2eResponse({ cleaned: true, runId });
  }
);
