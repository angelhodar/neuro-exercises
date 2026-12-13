import assert from "node:assert/strict";
import { before, mock } from "node:test";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as schema from "@/lib/db/schema";
import { setupDatabase } from "@/tests/support/integration/database";
import { setupServer } from "@/tests/support/integration/server";

const password = "Audit-password-2026";

export function setupAuth() {
  const { database, ready } = setupDatabase();
  const server = setupServer();

  function createLocalAuth(
    options: typeof import("@/lib/auth/auth.server").auth.options
  ) {
    const [organizationPlugin, adminPlugin] = options.plugins;
    return betterAuth({
      ...options,
      baseURL: "http://localhost:3000",
      database: drizzleAdapter(database, {
        provider: "pg",
        schema: {
          ...schema,
          account: schema.accounts,
          session: schema.sessions,
          user: schema.users,
          verification: schema.verifications,
        },
      }),
      emailAndPassword: options.emailAndPassword,
      logger: { disabled: true },
      // These calls run without a Next request store.
      plugins: [organizationPlugin, adminPlugin],
      rateLimit: { enabled: true, ...options.rateLimit },
    });
  }

  async function signIn(
    localAuth: ReturnType<typeof createLocalAuth>,
    email: string
  ) {
    const response = await localAuth.api.signInEmail({
      asResponse: true,
      body: { email, password },
    });
    assert.equal(response.status, 200);
    return response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
  }

  async function setup() {
    mock.method(console, "error", () => {
      // Suppress expected authorization denials from server actions.
    });

    process.env.BETTER_AUTH_SECRET =
      "isolated-auth-regression-test-secret-2026";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.BLOB_STORE_ID = "store_fixture";
    process.env.AGENT_BROWSER_SNAPSHOT_ID = "snap_review_fixture";
    process.env.AI_GATEWAY_API_KEY = "synthetic-gateway-test";
    process.env.SANDBOX_NAMESPACE = "auth-integration";

    const { auth } = await import("@/lib/auth/auth.server");
    const localAuth = createLocalAuth(auth.options);
    type ApiMethods = Record<string, (...args: unknown[]) => unknown>;
    const appApi = auth.api as unknown as ApiMethods;
    const testApi = localAuth.api as unknown as ApiMethods;
    for (const method of [
      "getSession",
      "createUser",
      "createOrganization",
      "updateOrganization",
      "deleteOrganization",
      "createInvitation",
      "removeMember",
      "addMember",
    ]) {
      mock.method(appApi, method, (...args: unknown[]) =>
        Reflect.apply(testApi[method], testApi, args)
      );
    }

    await ready;
    const owner = await localAuth.api.createUser({
      body: {
        email: "owner@example.invalid",
        name: "Owner",
        password,
        role: "user",
      },
    });
    const regular = await localAuth.api.createUser({
      body: {
        email: "member@example.invalid",
        name: "Member",
        password,
        role: "user",
      },
    });
    await localAuth.api.createUser({
      body: {
        email: "admin@example.invalid",
        name: "Admin",
        password,
        role: "admin",
      },
    });

    const ownerCookie = await signIn(localAuth, "owner@example.invalid");
    const memberCookie = await signIn(localAuth, "member@example.invalid");
    const adminCookie = await signIn(localAuth, "admin@example.invalid");
    return {
      ...server,
      database,
      localAuth,
      createLocalAuth,
      password,
      ownerCookie,
      memberCookie,
      adminCookie,
      ownerId: owner.user.id,
      memberId: regular.user.id,
    };
  }
  let context: Awaited<ReturnType<typeof setup>>;
  before(async () => {
    context = await setup();
  });
  return () => context;
}
