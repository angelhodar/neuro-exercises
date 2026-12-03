import { authorizeE2E, e2eResponse } from "@/lib/e2e/access";
import { e2eRunSchema } from "@/lib/e2e/fixtures";
import { commonErrors } from "@/lib/errors/catalog";
import { withAppRoute } from "@/lib/logs/request";
import { parseJsonBody } from "@/lib/utils/http";

export const DELETE = withAppRoute("fixtures.cleanup", async (request) => {
  const access = authorizeE2E(request);
  const { runId } = await parseJsonBody({
    request,
    schema: e2eRunSchema,
    validationError: commonErrors.INVALID_INPUT,
  });
  const { cleanupE2ERun } = await import("@/lib/e2e/repository");
  await cleanupE2ERun(runId, access.namespace, access.token);
  return e2eResponse({ cleaned: true, runId });
});
