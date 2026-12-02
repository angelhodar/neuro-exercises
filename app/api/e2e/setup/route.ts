import { authorizeE2E, e2eResponse } from "@/lib/e2e/access";
import { e2eRunSchema } from "@/lib/e2e/fixtures";
import { commonErrors, fixtureErrors } from "@/lib/errors/catalog";
import { errorResponse, withAppRoute } from "@/lib/logs/request";

export const POST = withAppRoute("fixtures.setup", async (request) => {
  const access = authorizeE2E(request);
  const input = e2eRunSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return errorResponse(commonErrors.INVALID_INPUT());
  }
  try {
    const { setupE2ERun } = await import("@/lib/e2e/repository");
    return e2eResponse(
      await setupE2ERun(input.data.runId, access.namespace, access.token)
    );
  } catch {
    return errorResponse(fixtureErrors.SETUP_FAILED());
  }
});
