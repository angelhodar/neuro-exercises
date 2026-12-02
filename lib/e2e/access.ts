import { createHash, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import { getSandboxNamespace } from "@/lib/sandbox/identity";

const headers = { "cache-control": "no-store" };

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function e2eResponse(body: unknown, status = 200) {
  return Response.json(body, { headers, status });
}

export function authorizeE2E(request: Request) {
  const { E2E_TOKEN: token } = config;
  if (
    config.VERCEL_ENV !== "preview" ||
    !token ||
    token.length < 32 ||
    !config.DATABASE_URL
  ) {
    return e2eResponse({ error: "Not found" }, 404);
  }

  let namespace: string;
  try {
    namespace = getSandboxNamespace();
  } catch {
    return e2eResponse({ error: "Not found" }, 404);
  }
  if (!namespace.startsWith("preview-")) {
    return e2eResponse({ error: "Not found" }, 404);
  }
  const authorization = request.headers.get("authorization") ?? "";
  if (authorization.length > 4096 || !authorization.startsWith("Bearer ")) {
    return e2eResponse({ error: "Unauthorized" }, 401);
  }
  if (!timingSafeEqual(digest(authorization.slice(7)), digest(token))) {
    return e2eResponse({ error: "Unauthorized" }, 401);
  }
  return { namespace, token };
}
