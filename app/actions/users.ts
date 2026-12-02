"use server";

import { desc, eq, inArray, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { accountAudit, auditPrivilegedAction } from "@/lib/auth/audit";
import { auth } from "@/lib/auth/auth.server";
import {
  getAuthSession,
  requireAdmin,
  requireAuth,
} from "@/lib/auth/require-auth";
import type { AuthUser } from "@/lib/auth/require-auth";
import { hasRole } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { member, users } from "@/lib/db/schema";
import { authErrors } from "@/lib/errors/catalog";
import { runServerAction } from "@/lib/evlog";
import { createUserSchema } from "@/lib/schemas/auth";

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const session = await getAuthSession();

    if (!session?.user) {
      return null;
    }

    return session.user;
  } catch {
    console.error("Could not resolve the current user");
    return null;
  }
}

export async function getUsers() {
  await requireAdmin();
  const allUsers = await db.query.users.findMany({
    orderBy: desc(users.createdAt),
    with: {
      memberships: {
        with: {
          organization: {
            columns: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      },
    },
  });

  return allUsers;
}

export async function getAvailableUsers() {
  const user = await requireAuth();
  const organizationIds = db
    .select({ id: member.organizationId })
    .from(member)
    .where(eq(member.userId, user.id));
  const sharedUserIds = db
    .select({ id: member.userId })
    .from(member)
    .where(inArray(member.organizationId, organizationIds));
  const allUsers = await db.query.users.findMany({
    columns: { email: true, id: true, name: true },
    orderBy: desc(users.createdAt),
    where: hasRole(user.role, "admin")
      ? undefined
      : or(eq(users.id, user.id), inArray(users.id, sharedUserIds)),
  });

  return allUsers;
}

interface CreateUserData {
  email: string;
  name: string;
  password: string;
  role: "user" | "admin";
}

export async function createUser(data: CreateUserData) {
  return await runServerAction(
    "account.create",
    authErrors.ACCOUNT_CREATE_FAILED,
    async (log) =>
      await auditPrivilegedAction(
        log,
        accountAudit.CREATE,
        authErrors.ACCOUNT_CREATE_FAILED,
        async (setTarget) => {
          const requestHeaders = await headers();
          await requireAdmin(requestHeaders, log);
          const result = await auth.api.createUser({
            body: createUserSchema.parse(data),
            headers: requestHeaders,
          });
          setTarget(result.user.id);
          revalidatePath("/dashboard/users");
          return { ok: true as const, user: result.user, error: undefined };
        }
      )
  );
}
