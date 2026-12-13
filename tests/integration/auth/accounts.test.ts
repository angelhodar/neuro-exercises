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

test("account provisioning audits success and denials without logging credentials", async (t) => {
  const {
    setRequestCookie,
    database,
    password,
    memberCookie,
    adminCookie,
    memberId,
  } = authFixture();
  const usersActions = await import("@/app/actions/users");

  const events: WideEvent[] = [];
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.audit?.action === "account.CREATE") {
        events.push(event);
      }
    })
  );
  const input = {
    email: "blocked@example.invalid",
    name: "Blocked",
    password,
    role: "admin" as const,
  };
  async function assertForbiddenUserManagement(cookie: string) {
    setRequestCookie(cookie);
    assert.ok((await usersActions.createUser(input)).error);
    await assert.rejects(usersActions.getUsers());
  }
  await assertForbiddenUserManagement("");
  await assertForbiddenUserManagement(memberCookie);
  assert.equal(
    await database.query.users.findFirst({
      where: eq(schema.users.email, input.email),
    }),
    undefined
  );
  setRequestCookie(adminCookie);
  const created = await usersActions.createUser({
    ...input,
    email: "allowed@example.invalid",
    role: "user",
  });
  assert.ok(created.ok);
  assert.equal(created.user.role, "user");
  assert.deepEqual(
    events.map((event) => event.audit?.outcome),
    ["denied", "denied", "success"]
  );
  assert.equal(events[1]?.audit?.actor.id, memberId);
  assert.equal(events[2]?.audit?.target?.id, created.user.id);
  assert.equal(events[2]?.audit?.context?.requestId, events[2]?.requestId);
  const output = JSON.stringify(events);
  assert.ok(!output.includes(input.email));
  assert.ok(!output.includes(password));
});

test("server-side validation rejects forged roles and short passwords", async () => {
  const { setRequestCookie, database, password, adminCookie } = authFixture();
  const usersActions = await import("@/app/actions/users");

  setRequestCookie(adminCookie);
  const invalidRole = {
    email: "forged@example.invalid",
    name: "Forged",
    password,
    role: "superadmin",
  };
  assert.ok(
    (
      await usersActions.createUser(
        invalidRole as Parameters<typeof usersActions.createUser>[0]
      )
    ).error
  );
  assert.ok(
    (
      await usersActions.createUser({
        email: "short@example.invalid",
        name: "Short",
        password: "x",
        role: "user",
      })
    ).error
  );
  assert.equal(
    await database.query.users.findFirst({
      where: eq(schema.users.email, invalidRole.email),
    }),
    undefined
  );
});
