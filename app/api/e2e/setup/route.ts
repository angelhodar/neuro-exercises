import { authorizeE2E, e2eResponse } from "@/lib/e2e/access";
import { e2eRunSchema } from "@/lib/e2e/fixtures";
import { commonErrors, fixtureErrors } from "@/lib/errors/catalog";
import { errorResponse, withAppRoute } from "@/lib/logs/evlog";

export const POST = withAppRoute(
  "/api/e2e/setup",
  "fixtures.setup",
  async (request, log) => {
    const access = authorizeE2E(request);
    const input = e2eRunSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!input.success) {
      return errorResponse(log, commonErrors.INVALID_INPUT());
    }
    try {
      const { setupE2ERun } = await import("@/lib/e2e/repository");
      return e2eResponse(
        await setupE2ERun(input.data.runId, access.namespace, access.token)
      );
    } catch {
      return errorResponse(log, fixtureErrors.SETUP_FAILED());
    }
  }
);
