import { identifyUser } from "evlog/better-auth";
import { headers } from "next/headers";
import { AuthError } from "@/lib/auth/auth-error";
import { auth } from "@/lib/auth/auth.server";
import { hasRole } from "@/lib/auth/roles";
import { tryUseLogger } from "@/lib/logs/evlog";

export type AuthUser = typeof auth.$Infer.Session.user;

export { AuthError } from "@/lib/auth/auth-error";

export async function getAuthSession(requestHeaders?: Headers) {
  const session = await auth.api.getSession({
    headers: requestHeaders ?? (await headers()),
    query: { disableCookieCache: true },
  });
  if (session) {
    const log = tryUseLogger();
    if (log) {
      identifyUser(log, session, { fields: ["id"], session: false });
    }
  }
  return session;
}

export async function requireAuth(requestHeaders?: Headers): Promise<AuthUser> {
  const session = await getAuthSession(requestHeaders);

  if (!session?.user) {
    throw new AuthError("Verified session required", 401);
  }

  return session.user;
}

export async function requireAdmin(requestHeaders?: Headers) {
  const user = await requireAuth(requestHeaders);
  if (!hasRole(user.role, "admin")) {
    throw new AuthError("Administrator permission required", 403);
  }
  return user;
}
