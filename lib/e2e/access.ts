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

function getFixtureConfig() {
  const { E2E_TOKEN: token } = config;
  if (
    config.VERCEL_ENV !== "preview" ||
    !token ||
    token.length < 32 ||
    !config.DATABASE_URL
  ) {
    return;
  }

  let namespace: string;
  try {
    namespace = getSandboxNamespace();
  } catch {
    return;
  }
  if (namespace.startsWith("preview-")) {
    return { namespace, token };
  }
}

export function isFixtureUser(id: string) {
  return /^e2e-[a-f0-9]{64}$/u.test(id) && Boolean(getFixtureConfig());
}

export function getE2ERateLimitRules() {
  // Parallel Playwright workers share the runner's IP address.
  return getFixtureConfig()
    ? { "/sign-in/email": { max: 20, window: 10 } }
    : undefined;
}

export function authorizeE2E(request: Request) {
  const fixture = getFixtureConfig();
  if (!fixture) {
    throw fixtureErrors.NOT_AVAILABLE();
  }
  const authorization = request.headers.get("authorization") ?? "";
  if (authorization.length > 4096 || !authorization.startsWith("Bearer ")) {
    throw fixtureErrors.UNAUTHORIZED();
  }
  if (!timingSafeEqual(digest(authorization.slice(7)), digest(fixture.token))) {
    throw fixtureErrors.UNAUTHORIZED();
  }
  return fixture;
}
