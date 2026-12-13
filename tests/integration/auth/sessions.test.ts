import assert from "node:assert/strict";
import { test } from "node:test";

import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("revoked sessions are rejected even with an unexpired cookie cache", async () => {
  const { setRequestCookie, database, localAuth, password, ownerCookie } =
    authFixture();
  const usersActions = await import("@/app/actions/users");
  const patientsActions = await import("@/app/actions/patients");

  setRequestCookie(ownerCookie);
  const creation = await patientsActions.createPatient({
    firstName: "Revoked session",
    lastName: "Test",
  });
  assert.ok(creation.ok);
  const response = await localAuth.api.signInEmail({
    asResponse: true,
    body: { email: "owner@example.invalid", password },
  });
  assert.equal(response.status, 200);
  const cachedCookie = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
  assert.ok(cachedCookie.includes("session_data="));
  const userSession = await localAuth.api.getSession({
    headers: new Headers({ cookie: cachedCookie }),
    query: { disableCookieCache: true },
  });
  assert.ok(userSession);
  await database
    .delete(schema.sessions)
    .where(eq(schema.sessions.id, userSession.session.id));
  assert.ok(
    await localAuth.api.getSession({
      headers: new Headers({ cookie: cachedCookie }),
    })
  );
  setRequestCookie(cachedCookie);
  assert.equal(await usersActions.getCurrentUser(), null);
  const denied = await patientsActions.updatePatient(creation.data.id, {
    firstName: "Revoked",
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "auth.SESSION_REQUIRED");
  const { NextRequest } = await import("next/server");
  const { POST } = await import("@/app/api/exercise-refinement/route");
  const refinement = await POST(
    new NextRequest("http://localhost:3000/api/exercise-refinement", {
      headers: { cookie: cachedCookie },
      method: "POST",
    })
  );
  assert.equal(refinement.status, 401);
});

test("demoted administrators lose privileged access despite cached admin data", async () => {
  const { setRequestCookie, database, localAuth, password, adminCookie } =
    authFixture();
  const usersActions = await import("@/app/actions/users");

  const cached = await localAuth.api.getSession({
    headers: new Headers({ cookie: adminCookie }),
  });
  assert.ok(adminCookie.includes("session_data="));
  assert.equal(cached?.user.role, "admin");
  const user = await database.query.users.findFirst({
    where: eq(schema.users.email, "admin@example.invalid"),
  });
  assert.ok(user);
  await database
    .update(schema.users)
    .set({ role: "user" })
    .where(eq(schema.users.id, user.id));
  setRequestCookie(adminCookie);
  await assert.rejects(usersActions.getUsers());
  assert.ok(
    (
      await usersActions.createUser({
        email: "demoted@example.invalid",
        name: "Demoted",
        password,
        role: "admin",
      })
    ).error
  );
  await database
    .update(schema.users)
    .set({ role: "admin" })
    .where(eq(schema.users.id, user.id));
});

test("database-backed rate limiting bounds concurrent login attempts", async () => {
  const { database, localAuth, createLocalAuth, password } = authFixture();

  const { auth } = await import("@/lib/auth/auth.server");
  const secondInstance = createLocalAuth(auth.options);
  const responses = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      (index % 2 === 0 ? localAuth : secondInstance).handler(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          body: JSON.stringify({ email: "missing@example.invalid", password }),
          headers: {
            "content-type": "application/json",
            origin: "http://localhost:3000",
            "x-forwarded-for": "192.0.2.42",
          },
          method: "POST",
        })
      )
    )
  );
  assert.ok(responses.some((response) => response.status === 429));
  const admitted = responses.filter((response) => response.status !== 429);
  assert.ok(admitted.length > 0 && admitted.length <= 3);
  for (const response of admitted) {
    assert.equal(response.status, 401);
  }
  assert.ok((await database.select().from(schema.rateLimit)).length > 0);
});
