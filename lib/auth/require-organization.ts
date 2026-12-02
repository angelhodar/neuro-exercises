import { and, eq } from "drizzle-orm";
import type { RequestLogger } from "evlog";
import { AuthError, requireAuth } from "@/lib/auth/require-auth";
import { hasRole } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { member } from "@/lib/db/schema";

export async function requireOrganizationMember(
  organizationId: string,
  log?: RequestLogger
) {
  const user = await requireAuth(undefined, log);
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, organizationId),
      eq(member.userId, user.id)
    ),
  });
  if (!membership) {
    throw new AuthError("Organization membership required", 403);
  }
  return membership;
}

export async function requireOrganizationManager(
  organizationId: string,
  log?: RequestLogger
) {
  const membership = await requireOrganizationMember(organizationId, log);
  if (
    !(hasRole(membership.role, "owner") || hasRole(membership.role, "admin"))
  ) {
    throw new AuthError("Organization manager role required", 403);
  }
  return membership;
}
