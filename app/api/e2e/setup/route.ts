import { authorizeE2E, e2eResponse } from "@/lib/e2e/access";
import { e2eSetupRequestSchema } from "@/lib/e2e/fixtures";
import { commonErrors, fixtureErrors } from "@/lib/errors/catalog";
import { withAppRoute } from "@/lib/logs/request";
import { parseJsonBody } from "@/lib/utils/http";

export const POST = withAppRoute(
  "fixtures.setup",
  fixtureErrors.SETUP_FAILED,
  async (request) => {
    const access = authorizeE2E(request);
    const { runId, withMedia } = await parseJsonBody({
      request,
      schema: e2eSetupRequestSchema,
      validationError: commonErrors.INVALID_INPUT,
    });
    const { setupE2ERun } = await import("@/lib/e2e/repository");
    return e2eResponse(
      await setupE2ERun(runId, access.namespace, access.token, withMedia)
    );
  }
);
