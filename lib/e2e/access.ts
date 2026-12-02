import { createHash, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import { fixtureErrors } from "@/lib/errors/catalog";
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
    throw fixtureErrors.NOT_AVAILABLE();
  }

  let namespace: string;
  try {
    namespace = getSandboxNamespace();
  } catch {
    throw fixtureErrors.NOT_AVAILABLE();
  }
  if (!namespace.startsWith("preview-")) {
    throw fixtureErrors.NOT_AVAILABLE();
  }
  const authorization = request.headers.get("authorization") ?? "";
  if (authorization.length > 4096 || !authorization.startsWith("Bearer ")) {
    throw fixtureErrors.UNAUTHORIZED();
  }
  if (!timingSafeEqual(digest(authorization.slice(7)), digest(token))) {
    throw fixtureErrors.UNAUTHORIZED();
  }
  return { namespace, token };
}
