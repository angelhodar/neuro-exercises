import assert from "node:assert/strict";
import { test } from "node:test";

import { eq } from "drizzle-orm";
import type { WideEvent } from "evlog";
import {
  enableDiagnosticsChannel,
  subscribeToWideEvents,
} from "evlog/diagnostics";
import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("organization APIs enforce ownership, membership, and last-owner protection", async (t) => {
  const {
    setRequestCookie,
    database,
    ownerCookie,
    memberCookie,
    adminCookie,
    ownerId,
    memberId,
  } = authFixture();
  const usersActions = await import("@/app/actions/users");
  const organizationsActions = await import("@/app/actions/organizations");
  await database.insert(schema.users).values({
    email: "outside@example.invalid",
    name: "Outside",
    id: "outside",
    role: "user",
  });

  const events: WideEvent[] = [];
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.audit?.action === "membership.ADD") {
        events.push(event);
      }
    })
  );
  setRequestCookie(ownerCookie);
  const created = await organizationsActions.createOrganization({
    name: "Audit Organization",
    slug: "audit-org",
  });
  assert.ok(created.ok && created.data);
  const organizationId = created.data.id;
  const storedOrganization = await database.query.organization.findFirst({
    where: eq(schema.organization.id, organizationId),
  });
  assert.equal(storedOrganization?.creatorId, ownerId);
  const creator = await database.query.member.findFirst({
    where: eq(schema.member.organizationId, organizationId),
  });
  assert.equal(creator?.role, "owner");
  assert.equal(
    (
      await organizationsActions.addMemberToOrganization(
        "member@example.invalid",
        "member",
        organizationId
      )
    ).ok,
    true
  );

  setRequestCookie(memberCookie);
  assert.ok(
    (
      await organizationsActions.addMemberToOrganization(
        "admin@example.invalid",
        "owner",
        organizationId
      )
    ).error
  );
  const blockedUpdate = await organizationsActions.updateOrganization(
    organizationId,
    {
      name: "Hijacked",
    }
  );
  assert.equal(blockedUpdate.ok, false);
  assert.equal(blockedUpdate.error.code, "auth.FORBIDDEN");
  assert.equal(
    (await organizationsActions.deleteOrganization(organizationId)).ok,
    false
  );
  assert.equal((await organizationsActions.getAllOrganizations()).length, 1);
  const directory = await usersActions.getAvailableUsers();
  assert.ok(directory.some((user) => user.id === ownerId));
  assert.ok(
    !directory.some((user) => user.email === "outside@example.invalid")
  );

  setRequestCookie();
  assert.ok(
    (
      await organizationsActions.addMemberToOrganization(
        "admin@example.invalid",
        "owner",
        organizationId
      )
    ).error
  );
  await assert.rejects(organizationsActions.getOrgMembers(organizationId));
  await assert.rejects(organizationsActions.getAllOrganizations());

  setRequestCookie(adminCookie);
  assert.ok(
    (
      await organizationsActions.addMemberToOrganization(
        "admin@example.invalid",
        "owner",
        organizationId
      )
    ).error
  );

  setRequestCookie(ownerCookie);
  assert.equal(
    (
      await organizationsActions.addMemberToOrganization(
        "admin@example.invalid",
        "admin",
        organizationId
      )
    ).ok,
    true
  );
  setRequestCookie(adminCookie);
  const promotion = await organizationsActions.addMemberToOrganization(
    "outside@example.invalid",
    "owner",
    organizationId
  );
  assert.equal(promotion.ok, false);
  assert.equal(promotion.error.code, "auth.FORBIDDEN");
  await organizationsActions.updateOrganization(organizationId, {
    name: "Managed by admin",
  });
  const updatedOrganization = await database.query.organization.findFirst({
    where: eq(schema.organization.id, organizationId),
  });
  assert.equal(updatedOrganization?.creatorId, ownerId);
  assert.equal(
    (await organizationsActions.deleteOrganization(organizationId)).ok,
    false
  );

  setRequestCookie(ownerCookie);
  assert.equal(
    (
      await organizationsActions.removeMemberFromOrganization(
        organizationId,
        ownerId
      )
    ).ok,
    false
  );
  await organizationsActions.removeMemberFromOrganization(
    organizationId,
    memberId
  );
  setRequestCookie(memberCookie);
  await assert.rejects(
    organizationsActions.getOrganizationById(organizationId)
  );
  await assert.rejects(organizationsActions.getOrgMembers(organizationId));
  assert.equal(events[0]?.audit?.outcome, "success");
  assert.equal(events[0]?.audit?.context?.tenantId, organizationId);
  assert.equal(events[1]?.audit?.outcome, "denied");
  assert.equal(events[1]?.audit?.actor.id, memberId);
  assert.equal(events[1]?.audit?.context?.tenantId, undefined);
  assert.equal(events[1]?.audit?.target, undefined);
});

test("accepting an invitation requires verified ownership of the recipient email", async () => {
  const {
    setRequestCookie,
    database,
    localAuth,
    ownerCookie,
    memberCookie,
    memberId,
  } = authFixture();
  const organizationsActions = await import("@/app/actions/organizations");

  setRequestCookie(ownerCookie);
  const organization = await organizationsActions.createOrganization({
    name: "Invitation test",
    slug: "invitation-test",
  });
  assert.ok(organization.ok && organization.data);
  const organizationId = organization.data.id;
  const invitation = await localAuth.api.createInvitation({
    body: { email: "member@example.invalid", organizationId, role: "member" },
    headers: new Headers({ cookie: ownerCookie }),
  });
  await assert.rejects(
    localAuth.api.acceptInvitation({
      body: { invitationId: invitation.id },
      headers: new Headers({ cookie: memberCookie }),
    })
  );
  assert.equal(
    await database.query.member.findFirst({
      where: (member, { and, eq: equals }) =>
        and(
          equals(member.userId, memberId),
          equals(member.organizationId, organizationId)
        ),
    }),
    undefined
  );
});
