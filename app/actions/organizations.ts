"use server";

import { and, desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { auditPrivilegedAction, membershipAudit } from "@/lib/auth/audit";
import { auth } from "@/lib/auth/auth.server";
import { requireAdmin, requireAuth } from "@/lib/auth/require-auth";
import {
  requireOrganizationManager,
  requireOrganizationMember,
} from "@/lib/auth/require-organization";
import { hasRole } from "@/lib/auth/roles";
import { db } from "@/lib/db";
import { invitation, member, organization, users } from "@/lib/db/schema";
import type { UpdateOrganization } from "@/lib/db/schema";
import { authErrors, organizationErrors } from "@/lib/errors/catalog";
import { useLogger } from "@/lib/logs/evlog";
import { withEvlogServerAction } from "@/lib/logs/server-action";
import {
  addOrganizationMemberSchema,
  organizationInputSchema,
  organizationRoleSchema,
  organizationSlugSchema,
} from "@/lib/schemas/auth";

function parseMetadata(value: string | null | undefined) {
  if (!value) {
    return;
  }
  try {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(value));
  } catch {
    // Preserve legacy free-text metadata when using Better Auth's object API.
    return { description: value };
  }
}

export async function getCurrentUserOrganizations() {
  try {
    const user = await requireAuth();
    const memberships = await db.query.member.findMany({
      orderBy: desc(member.createdAt),
      where: eq(member.userId, user.id),
      with: { organization: true },
    });
    return memberships.map((membership) => membership.organization);
  } catch {
    console.error("Could not list organizations for the current user");
    return [];
  }
}

export async function getAllOrganizations() {
  const user = await requireAuth();
  const organizationIds = db
    .select({ id: member.organizationId })
    .from(member)
    .where(eq(member.userId, user.id));
  return await db.query.organization.findMany({
    orderBy: desc(organization.createdAt),
    where: hasRole(user.role, "admin")
      ? undefined
      : inArray(organization.id, organizationIds),
    with: {
      invitations: { columns: { status: true } },
      members: { columns: { id: true, role: true, userId: true } },
    },
  });
}

export async function getOrganizationById(id: string) {
  const user = await requireAuth();
  const membership = hasRole(user.role, "admin")
    ? null
    : await requireOrganizationMember(id);
  const canManage =
    hasRole(user.role, "admin") ||
    hasRole(membership?.role, "admin") ||
    hasRole(membership?.role, "owner");
  const org = await db.query.organization.findFirst({
    where: eq(organization.id, id),
    with: {
      members: {
        with: { user: { columns: { email: true, id: true, name: true } } },
      },
    },
  });
  if (!org) {
    return;
  }
  const invitations = canManage
    ? await db.query.invitation.findMany({
        where: eq(invitation.organizationId, id),
      })
    : [];
  return { ...org, invitations };
}

export const createOrganization = withEvlogServerAction(
  "organization.create",
  organizationErrors.SAVE_FAILED,
  async (data: z.input<typeof organizationInputSchema>) => {
    await requireAuth();
    const input = organizationInputSchema.parse(data);
    const slug =
      input.slug ||
      input.name
        .toLowerCase()
        .replaceAll(/\s+/g, "-")
        .replaceAll(/[^a-z0-9-]/g, "");
    const parsedSlug = organizationSlugSchema.parse(slug);
    const created = await auth.api.createOrganization({
      body: {
        keepCurrentActiveOrganization: true,
        logo: input.logo || undefined,
        metadata: parseMetadata(input.metadata),
        name: input.name,
        slug: parsedSlug,
      },
      headers: await headers(),
    });
    revalidatePath("/dashboard/organizations");
    return { data: created, ok: true as const };
  }
);

export const updateOrganization = withEvlogServerAction(
  "organization.update",
  organizationErrors.SAVE_FAILED,
  async (id: string, data: UpdateOrganization) => {
    await requireOrganizationManager(id);
    const input = organizationInputSchema.partial().parse(data);
    const updated = await auth.api.updateOrganization({
      body: {
        data: {
          logo: input.logo,
          metadata: parseMetadata(input.metadata),
          name: input.name,
          slug: input.slug || undefined,
        },
        organizationId: id,
      },
      headers: await headers(),
    });
    revalidatePath("/dashboard/organizations");
    revalidatePath(`/dashboard/organizations/${id}`);
    return { data: updated, ok: true as const };
  }
);

export const deleteOrganization = withEvlogServerAction(
  "organization.delete",
  organizationErrors.SAVE_FAILED,
  async (id: string) => {
    const membership = await requireOrganizationManager(id);
    if (!hasRole(membership.role, "owner")) {
      throw authErrors.FORBIDDEN();
    }
    await auth.api.deleteOrganization({
      body: { organizationId: id },
      headers: await headers(),
    });
    revalidatePath("/dashboard/organizations");
    revalidatePath(`/dashboard/organizations/${id}`);
    return { ok: true as const };
  }
);

async function auditMembershipChange<T>(
  action: Parameters<typeof auditPrivilegedAction>[0],
  organizationId: string,
  perform: (
    membership: Awaited<ReturnType<typeof requireOrganizationManager>>,
    setSubject: (subject: { invitationId?: string; userId?: string }) => void
  ) => Promise<T>
) {
  return await auditPrivilegedAction(
    action,
    organizationErrors.MEMBER_CHANGE_FAILED,
    async (setTarget) => {
      const membership = await requireOrganizationManager(organizationId);
      setTarget(membership.organizationId);
      useLogger().set({ authorizedOrganizationId: membership.organizationId });
      return await perform(membership, (subject) => {
        setTarget(membership.organizationId, subject);
      });
    }
  );
}

export const inviteUserToOrganization = withEvlogServerAction(
  "membership.invite",
  organizationErrors.MEMBER_CHANGE_FAILED,
  async (organizationId: string, email: string, role?: string) =>
    await auditMembershipChange(
      membershipAudit.INVITE,
      organizationId,
      async (membership, setSubject) => {
        const parsedRole = organizationRoleSchema.parse(
          role === undefined ? "member" : role
        );
        if (parsedRole === "owner" && !hasRole(membership.role, "owner")) {
          throw authErrors.FORBIDDEN();
        }
        const created = await auth.api.createInvitation({
          body: {
            email: z.email().parse(email),
            organizationId,
            role: parsedRole,
          },
          headers: await headers(),
        });
        setSubject({ invitationId: created.id });
        revalidatePath("/dashboard/organizations");
        return { data: created, ok: true as const };
      }
    )
);

export const removeMemberFromOrganization = withEvlogServerAction(
  "membership.remove",
  organizationErrors.MEMBER_CHANGE_FAILED,
  async (organizationId: string, userId: string) =>
    await auditMembershipChange(
      membershipAudit.REMOVE,
      organizationId,
      async (_membership, setSubject) => {
        const target = await db.query.member.findFirst({
          where: and(
            eq(member.organizationId, organizationId),
            eq(member.userId, userId)
          ),
        });
        if (!target) {
          throw organizationErrors.MEMBER_NOT_FOUND();
        }
        setSubject({ userId: target.userId });
        await auth.api.removeMember({
          body: { memberIdOrEmail: target.id, organizationId },
          headers: await headers(),
        });
        revalidatePath("/dashboard/organizations");
        revalidatePath(`/dashboard/organizations/${organizationId}`);
        return { ok: true as const };
      }
    )
);

export async function getOrgMembers(organizationId?: string) {
  const user = await requireAuth();
  if (organizationId && !hasRole(user.role, "admin")) {
    await requireOrganizationMember(organizationId);
  } else if (!organizationId) {
    await requireAdmin();
  }
  return await db.query.member.findMany({
    orderBy: member.createdAt,
    where: organizationId
      ? eq(member.organizationId, organizationId)
      : undefined,
    with: {
      organization: { columns: { id: true, name: true, slug: true } },
      user: {
        columns: { createdAt: true, email: true, id: true, name: true },
      },
    },
  });
}

export const addMemberToOrganization = withEvlogServerAction(
  "membership.add",
  organizationErrors.MEMBER_CHANGE_FAILED,
  async (
    email: string,
    role: "member" | "admin" | "owner",
    organizationId: string
  ) =>
    await auditMembershipChange(
      membershipAudit.ADD,
      organizationId,
      async (membership, setSubject) => {
        const input = addOrganizationMemberSchema.parse({
          email,
          organizationId,
          role,
        });
        if (input.role === "owner" && !hasRole(membership.role, "owner")) {
          throw authErrors.FORBIDDEN();
        }
        const target = await db.query.users.findFirst({
          columns: { id: true },
          where: eq(users.email, input.email),
        });
        if (!target) {
          throw organizationErrors.USER_NOT_FOUND();
        }
        setSubject({ userId: target.id });
        await auth.api.addMember({
          body: {
            organizationId: input.organizationId,
            role: input.role,
            userId: target.id,
          },
        });
        revalidatePath(`/dashboard/organizations/${organizationId}`);
        revalidatePath("/dashboard/organizations");
        return { ok: true as const, error: undefined };
      }
    )
);
