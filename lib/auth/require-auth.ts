import type { RequestLogger } from "evlog";
import { identifyUser } from "evlog/better-auth";
import { headers } from "next/headers";
import { AuthError } from "@/lib/auth/auth-error";
import { auth } from "@/lib/auth/auth.server";
import { hasRole } from "@/lib/auth/roles";

export type AuthUser = typeof auth.$Infer.Session.user;

export { AuthError } from "@/lib/auth/auth-error";

export async function getAuthSession(
  requestHeaders?: Headers,
  log?: RequestLogger
) {
  const session = await auth.api.getSession({
    headers: requestHeaders ?? (await headers()),
    query: { disableCookieCache: true },
  });
  if (log && session) {
    identifyUser(log, session, { fields: ["id"], session: false });
  }
  return session;
}

export async function requireAuth(
  requestHeaders?: Headers,
  log?: RequestLogger
): Promise<AuthUser> {
  const session = await getAuthSession(requestHeaders, log);

  if (!session?.user) {
    throw new AuthError("Verified session required", 401);
  }

  return session.user;
}

export async function requireAdmin(
  requestHeaders?: Headers,
  log?: RequestLogger
) {
  const user = await requireAuth(requestHeaders, log);
  if (!hasRole(user.role, "admin")) {
    throw new AuthError("Administrator permission required", 403);
  }
  return user;
}
