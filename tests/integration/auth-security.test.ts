import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire, Module, registerHooks } from "node:module";
import { text } from "node:stream/consumers";
import { after, before, mock, test } from "node:test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { PGlite } from "@electric-sql/pglite";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import type { WideEvent } from "evlog";
import {
  enableDiagnosticsChannel,
  subscribeToWideEvents,
} from "evlog/diagnostics";
import { z } from "zod";
import type { ExerciseRefinementMessage } from "@/lib/ai/agents/refiner/agent";
import * as schema from "@/lib/db/schema";

const require = createRequire(`${process.cwd()}/package.json`);
// Use the server-only marker's empty server export outside Next's bundler.
const serverOnlyHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return nextResolve(specifier, {
        ...context,
        conditions: [...context.conditions, "react-server"],
      });
    }
    return nextResolve(specifier, context);
  },
});
const postgres = new PGlite();
const database = drizzle(postgres, { schema });
const password = "Audit-password-2026";
let requestHeaders = new Headers();
let usersActions: typeof import("@/app/actions/users");
let organizationsActions: typeof import("@/app/actions/organizations");
let patientsActions: typeof import("@/app/actions/patients");
let localAuth: ReturnType<typeof createLocalAuth>;
let ownerCookie: string;
let memberCookie: string;
let adminCookie: string;
let ownerId: string;
let memberId: string;
let deferredAfter: (() => unknown)[] | undefined;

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

function setRequestCookie(cookie = "") {
  requestHeaders = new Headers({ cookie });
}

async function signIn(email: string) {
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

before(async () => {
  // Authorization denials are expected; failed assertions still report their errors.
  mock.method(console, "error", () => {});
  // All application DB operations are redirected to an isolated PostgreSQL engine.
  // No Neon connection is used, even if the developer has a configured .env file.
  process.env.DATABASE_URL = "postgresql://audit:audit@localhost:5432/audit";
  process.env.BETTER_AUTH_SECRET = "isolated-auth-regression-test-secret-2026";
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.BLOB_STORE_ID = "store_fixture";
  process.env.AGENT_BROWSER_SNAPSHOT_ID = "snap_review_fixture";
  process.env.AI_GATEWAY_API_KEY = "synthetic-gateway-test";
  process.env.SANDBOX_NAMESPACE = "auth-integration";

  // The vector-only migration is unrelated to auth/patients and requires pgvector.
  const migrations = await Promise.all(
    [
      "0000_sudden_sunspot.sql",
      "0001_charming_aaron_stack.sql",
      "0002_romantic_frog_thor.sql",
      "0004_overrated_sebastian_shaw.sql",
      "0005_lazy_thunderbird.sql",
      "0006_many_red_shift.sql",
      "0007_boring_the_spike.sql",
      "0008_last_jackpot.sql",
    ].map((filename) => readFile(`drizzle/${filename}`, "utf-8"))
  );
  await postgres.exec(migrations.join("\n"));
  await postgres.exec(`
    INSERT INTO users (id, email, name) VALUES ('legacy-user', 'legacy@example.invalid', NULL), ('later-user', 'later@example.invalid', 'Later');
    INSERT INTO organizations (id, name, slug) VALUES ('legacy-org', 'Legacy', NULL), ('owned-org', 'Owned', 'owned-org');
    INSERT INTO members (id, organization_id, user_id, role, created_at) VALUES
      ('legacy-admin', 'legacy-org', 'legacy-user', 'admin', '2020-01-01'),
      ('later-admin', 'legacy-org', 'later-user', 'admin', '2020-01-02'),
      ('preserved-admin', 'owned-org', 'later-user', 'admin', '2020-01-01'),
      ('existing-owner', 'owned-org', 'legacy-user', 'owner', '2020-01-02');
  `);
  await postgres.exec(await readFile("drizzle/0009_public_sage.sql", "utf-8"));
  await postgres.exec(
    await readFile("drizzle/0010_exercise_requirement_drafts.sql", "utf-8")
  );
  await postgres.exec(
    await readFile("drizzle/0011_organization_creator.sql", "utf-8")
  );
  await postgres.exec(
    await readFile("drizzle/0012_exercise_functional_reviews.sql", "utf-8")
  );

  const nextHeaders = require("next/headers") as typeof import("next/headers");
  const nextCache = require("next/cache") as typeof import("next/cache");
  const nextServer = require("next/server") as typeof import("next/server");
  mock.method(nextHeaders, "headers", () => Promise.resolve(requestHeaders));
  mock.method(nextCache, "revalidatePath", () => {});
  mock.method(
    nextServer,
    "after",
    (task: Parameters<typeof nextServer.after>[0]) => {
      if (typeof task === "function") {
        if (deferredAfter) {
          deferredAfter.push(task);
          return;
        }
        // These handlers are called outside Next's server; let their drains complete.
        queueMicrotask(() => {
          void task();
        });
      }
    }
  );

  const { db } = await import("@/lib/db");
  Object.assign(db.query, database.query);
  mock.method(
    db,
    "transaction",
    database.transaction.bind(database) as unknown as typeof db.transaction
  );
  mock.method(db, "select", database.select.bind(database));
  mock.method(
    db,
    "insert",
    database.insert.bind(database) as unknown as typeof db.insert
  );
  mock.method(
    db,
    "update",
    database.update.bind(database) as unknown as typeof db.update
  );
  mock.method(
    db,
    "delete",
    database.delete.bind(database) as unknown as typeof db.delete
  );

  const { auth } = await import("@/lib/auth/auth.server");
  localAuth = createLocalAuth(auth.options);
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

  usersActions = await import("@/app/actions/users");
  organizationsActions = await import("@/app/actions/organizations");
  patientsActions = await import("@/app/actions/patients");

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
  ownerId = owner.user.id;
  memberId = regular.user.id;
  ownerCookie = await signIn("owner@example.invalid");
  memberCookie = await signIn("member@example.invalid");
  adminCookie = await signIn("admin@example.invalid");
});

after(async () => {
  serverOnlyHook.deregister();
  mock.restoreAll();
  await postgres.close();
});

test("auth migration backfills required fields and preserves/promotes organization owners", async () => {
  const legacyUser = await database.query.users.findFirst({
    where: eq(schema.users.id, "legacy-user"),
  });
  const legacyOrganization = await database.query.organization.findFirst({
    where: eq(schema.organization.id, "legacy-org"),
  });
  const legacyAdmin = await database.query.member.findFirst({
    where: eq(schema.member.id, "legacy-admin"),
  });
  const existingOwner = await database.query.member.findFirst({
    where: eq(schema.member.id, "existing-owner"),
  });
  assert.equal(legacyUser?.name, "legacy@example.invalid");
  assert.equal(legacyOrganization?.slug, "legacy-legacy-org");
  assert.equal(legacyAdmin?.role, "owner");
  assert.equal(existingOwner?.role, "owner");
  const laterAdmin = await database.query.member.findFirst({
    where: eq(schema.member.id, "later-admin"),
  });
  const preservedAdmin = await database.query.member.findFirst({
    where: eq(schema.member.id, "preserved-admin"),
  });
  assert.equal(laterAdmin?.role, "admin");
  assert.equal(preservedAdmin?.role, "admin");
});

test("account provisioning audits success and denials without logging credentials", async (t) => {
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

test("organization APIs enforce ownership, membership, and last-owner protection", async (t) => {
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
  assert.ok(!directory.some((user) => user.email === "legacy@example.invalid"));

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
  assert.ok(
    (
      await organizationsActions.addMemberToOrganization(
        "allowed@example.invalid",
        "owner",
        organizationId
      )
    ).error
  );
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

test("media upload delegation requires authentication and uses OIDC for one pathname", async (t) => {
  const { POST } = await import("@/app/api/media/upload/route");
  const originalEnv = process.env;
  const signedTokenRequests: {
    authorization: string | undefined;
    body: string;
    storeId: string | string[] | undefined;
    url: string | undefined;
  }[] = [];
  const server = createServer((incoming, response) => {
    text(incoming)
      .then((body) => {
        signedTokenRequests.push({
          authorization: incoming.headers.authorization,
          body,
          storeId: incoming.headers["x-vercel-blob-store-id"],
          url: incoming.url,
        });
        response.setHeader("content-type", "application/json");
        return response.end(
          JSON.stringify({
            clientSigningToken: "fixture-signing-key",
            delegationToken: `${Buffer.from(body).toString("base64url")}.fixture`,
            validUntil: Date.now() + 60_000,
          })
        );
      })
      .catch(() => response.writeHead(400).end());
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    process.env = originalEnv;
  });
  await listening;
  const address = server.address();
  assert.ok(address && typeof address === "object");

  process.env = {
    ...originalEnv,
    BLOB_WEBHOOK_PUBLIC_KEY: "",
    VERCEL_BLOB_API_URL: `http://127.0.0.1:${address.port}`,
  };
  delete process.env.BLOB_READ_WRITE_TOKEN;

  const pathname = "library/audit.png";
  function uploadRequest(cookie = "", blobPathname = pathname) {
    return new Request("http://localhost:3000/api/media/upload", {
      body: JSON.stringify({
        payload: {
          clientPayload: null,
          multipart: true,
          pathname: blobPathname,
        },
        type: "blob.generate-presigned-url",
      }),
      headers: { "content-type": "application/json", cookie },
      method: "POST",
    });
  }

  assert.equal((await POST(uploadRequest())).status, 401);

  const claims = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  const oidcToken = `e30.${claims}.fixture`;
  process.env.BLOB_WEBHOOK_PUBLIC_KEY = "fixture-webhook-public-key";
  process.env.VERCEL_OIDC_TOKEN = oidcToken;
  delete process.env.VERCEL_OIDC_TOKEN_FILE;
  assert.equal((await POST(uploadRequest())).status, 401);
  assert.equal((await POST(uploadRequest(ownerCookie, "*"))).status, 400);
  assert.equal(signedTokenRequests.length, 0);

  const response = await POST(uploadRequest(ownerCookie));
  assert.equal(response.status, 200);
  const payload: unknown = await response.json();
  assert.match(
    JSON.stringify(payload),
    /"type":"blob\.generate-presigned-url"/
  );
  assert.match(JSON.stringify(payload), /"signature":"[^"]+"/);
  assert.doesNotMatch(JSON.stringify(payload), /fixture-signing-key/);
  assert.equal(signedTokenRequests.length, 1);
  assert.equal(signedTokenRequests[0].url, "/signed-token");
  assert.equal(signedTokenRequests[0].authorization, `Bearer ${oidcToken}`);
  assert.equal(signedTokenRequests[0].storeId, "fixture");
  assert.deepEqual(JSON.parse(signedTokenRequests[0].body), {
    allowedContentTypes: ["image/*", "audio/*", "video/*"],
    operations: ["put"],
    pathname,
  });
});

test("media upload completion verifies the original event without a session", async (t) => {
  const { POST } = await import("@/app/api/media/upload/route");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  t.mock.property(process, "env", {
    ...process.env,
    BLOB_WEBHOOK_PUBLIC_KEY: publicKey.export({ format: "pem", type: "spki" }),
  });

  const event = {
    payload: { blob: { pathname: "library/audit.png" }, tokenPayload: null },
    type: "blob.upload-completed",
  };
  const signedBody = JSON.stringify(event);
  const signature = sign(null, Buffer.from(signedBody), privateKey).toString(
    "hex"
  );
  const callbackRequest = (body: string) =>
    new Request("http://localhost:3000/api/media/upload", {
      body,
      headers: {
        "content-type": "application/json",
        "x-vercel-signature": signature,
      },
      method: "POST",
    });

  const response = await POST(callbackRequest(signedBody));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    response: "ok",
    type: "blob.upload-completed",
  });

  const tampered = await POST(
    callbackRequest(
      JSON.stringify({
        ...event,
        payload: { ...event.payload, tokenPayload: "changed" },
      })
    )
  );
  assert.equal(tampered.status, 400);
  assert.match(await tampered.text(), /media\.UPLOAD_REJECTED/u);
});

test("generation requests enforce authentication, validation, and exercise ownership", async (t) => {
  // The Pi runtime is ESM-only; this suite runs through tsx's CommonJS loader.
  // Substitute the agent before loading the route, also preventing paid calls.
  const agentPath = require.resolve("./lib/ai/agents/implementator/agent.ts");
  const previousAgent = require.cache[agentPath];
  const agentModule = new Module(agentPath);
  agentModule.exports = {
    exerciseAgent: {
      createSession() {
        throw new Error("Unexpected agent session in authorization test");
      },
      stream() {
        throw new Error("Unexpected agent call in authorization test");
      },
    },
  };
  require.cache[agentPath] = agentModule;
  t.after(() => {
    if (previousAgent) {
      require.cache[agentPath] = previousAgent;
    } else {
      Reflect.deleteProperty(require.cache, agentPath);
    }
  });
  const { NextRequest } = await import("next/server");
  const { POST } = await import("@/app/api/chat/route");
  function postRaw(body: string) {
    const request = new NextRequest("http://localhost:3000/api/chat", {
      body,
      headers: requestHeaders,
      method: "POST",
    });
    return POST(request);
  }
  const post = (body: unknown) => postRaw(JSON.stringify(body));
  const messages = [
    { id: "user", parts: [{ text: "Refine", type: "text" }], role: "user" },
  ];
  setRequestCookie();
  const anonymous = await postRaw("{");
  assert.equal(anonymous.status, 401);
  assert.match(await anonymous.text(), /auth\.SESSION_REQUIRED/u);

  setRequestCookie(ownerCookie);
  await Promise.all(
    [postRaw("{"), post({ messages, slug: 123 })].map(async (result) => {
      const response = await result;
      assert.equal(response.status, 400);
      z.strictObject({
        error: z.strictObject({
          code: z.literal("exercise.INVALID_GENERATION_REQUEST"),
          requestId: z.uuid(),
        }),
      }).parse(await response.json());
    })
  );
  assert.equal((await post({ messages, slug: "missing" })).status, 404);
  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: ownerId,
      displayName: "Private generation",
      slug: "private-generation",
    })
    .returning();
  setRequestCookie(memberCookie);
  const foreign = await post({ messages, slug: "private-generation" });
  assert.equal(foreign.status, 403);
  assert.match(await foreign.text(), /auth\.FORBIDDEN/u);
  setRequestCookie(ownerCookie);
  const noGeneration = await post({ messages, slug: "private-generation" });
  assert.equal(noGeneration.status, 400);
  assert.match(await noGeneration.text(), /exercise\.GENERATION_MISSING/u);

  const {
    createInitialGeneration,
    getExerciseGenerations,
    saveGenerationPreview,
  } = await import("@/lib/exercises/generations");
  const generation = await createInitialGeneration(
    exercise.id,
    "Private prompt"
  );
  assert.ok(generation);
  const previewName = `auth-integration-exercise-preview-${generation.id}-12345678`;
  assert.equal(await saveGenerationPreview(generation.id, previewName), null);
  setRequestCookie(memberCookie);
  assert.deepEqual(await getExerciseGenerations(exercise.id), []);
  assert.equal(
    await createInitialGeneration(exercise.id, "Foreign prompt"),
    null
  );
  setRequestCookie(ownerCookie);
  const [saved] = await getExerciseGenerations(exercise.id);
  assert.equal(saved.id, generation.id);
  assert.equal(saved.status, "PENDING");
});

test("anonymous patient mutations are denied and reads retain their fallbacks", async () => {
  setRequestCookie();
  assert.deepEqual(await patientsActions.getPatients(), []);
  assert.equal(await patientsActions.getPatientById(1), null);
  const creation = await patientsActions.createPatient({
    firstName: "Private",
    lastName: "Patient",
  });
  assert.equal(creation.ok, false);
  assert.equal(creation.error.code, "auth.SESSION_REQUIRED");
  const mutations = [
    () => patientsActions.updatePatient(1, { firstName: "Changed" }),
    () => patientsActions.deletePatient(1),
    () =>
      patientsActions.createPatientSession({
        discipline: "speech",
        patientId: 1,
        type: "therapy",
      }),
    () =>
      patientsActions.updatePatientSession(1, 1, { observations: "Changed" }),
    () => patientsActions.deletePatientSession(1, 1),
    () =>
      patientsActions.createPatientTest({
        evaluatedProcess: "memory",
        patientId: 1,
      }),
    () => patientsActions.updatePatientTest(1, 1, { score: "Changed" }),
    () => patientsActions.deletePatientTest(1, 1),
  ];
  await Promise.all(
    mutations.map(async (mutate) => {
      const result = await mutate();
      assert.equal(result.ok, false);
      assert.equal(result.error.code, "auth.SESSION_REQUIRED");
    })
  );
});

test("patient data and child records cannot be accessed or mutated by another user", async () => {
  setRequestCookie(ownerCookie);
  const creation = await patientsActions.createPatient({
    firstName: "Private",
    lastName: "Patient",
  });
  assert.ok(creation.ok);
  const patient = creation.data;
  const sessionCreation = await patientsActions.createPatientSession({
    discipline: "speech",
    patientId: patient.id,
    type: "therapy",
  });
  assert.ok(sessionCreation.ok);
  const session = sessionCreation.data;
  const testCreation = await patientsActions.createPatientTest({
    evaluatedProcess: "memory",
    patientId: patient.id,
    sessionId: session.id,
  });
  assert.ok(testCreation.ok);
  const result = testCreation.data;

  setRequestCookie(memberCookie);
  assert.equal(await patientsActions.getPatientById(patient.id), undefined);
  const foreignMutations = await Promise.all([
    patientsActions.updatePatient(patient.id, { firstName: "Hijacked" }),
    patientsActions.deletePatient(patient.id),
    patientsActions.createPatientSession({
      discipline: "speech",
      patientId: patient.id,
      type: "therapy",
    }),
    patientsActions.updatePatientSession(session.id, patient.id, {
      observations: "Hijacked",
    }),
    patientsActions.deletePatientSession(session.id, patient.id),
    patientsActions.createPatientTest({
      evaluatedProcess: "memory",
      patientId: patient.id,
    }),
    patientsActions.updatePatientTest(result.id, patient.id, {
      score: "Hijacked",
    }),
    patientsActions.deletePatientTest(result.id, patient.id),
  ]);
  for (const mutation of foreignMutations) {
    assert.equal(mutation.ok, false);
    assert.equal(mutation.error.code, "patient.NOT_FOUND");
  }

  const ownCreation = await patientsActions.createPatient({
    firstName: "Other",
    lastName: "Patient",
  });
  assert.ok(ownCreation.ok);
  const ownPatient = ownCreation.data;
  const wrongParent = await patientsActions.updatePatientSession(
    session.id,
    ownPatient.id,
    {
      observations: "Wrong parent",
    }
  );
  assert.equal(wrongParent.ok, false);
  assert.equal(wrongParent.error.code, "patient.SESSION_NOT_FOUND");
  const wrongSession = await patientsActions.createPatientTest({
    evaluatedProcess: "memory",
    patientId: ownPatient.id,
    sessionId: session.id,
  });
  assert.equal(wrongSession.ok, false);
  assert.equal(wrongSession.error.code, "patient.SESSION_NOT_FOUND");
  assert.equal(
    (
      await database.query.patients.findFirst({
        where: eq(schema.patients.id, patient.id),
      })
    )?.firstName,
    "Private"
  );

  setRequestCookie(ownerCookie);
  await patientsActions.updatePatient(patient.id, { firstName: "Updated" });
  await patientsActions.updatePatientSession(session.id, patient.id, {
    observations: "Updated",
  });
  await patientsActions.updatePatientTest(result.id, patient.id, {
    score: "Updated",
  });
  const updated = await patientsActions.getPatientById(patient.id);
  assert.equal(updated?.firstName, "Updated");
  assert.equal(
    (
      await database.query.patientSessions.findFirst({
        where: eq(schema.patientSessions.id, session.id),
      })
    )?.observations,
    "Updated"
  );
  assert.equal(
    (
      await database.query.patientTests.findFirst({
        where: eq(schema.patientTests.id, result.id),
      })
    )?.score,
    "Updated"
  );
});

test("presets can be read and deleted only by their creator", async () => {
  const { createExercisePreset, deleteExercisePreset, getExercisePresets } =
    await import("@/app/actions/presets");
  const [exercise] = await database
    .insert(schema.exercises)
    .values({ displayName: "Preset privacy", slug: "preset-privacy" })
    .returning();
  setRequestCookie(ownerCookie);
  const presetCreation = await createExercisePreset({
    config: {
      automaticNextQuestion: true,
      endConditionType: "questions",
      timeLimitSeconds: 0,
      totalQuestions: 2,
    },
    exerciseId: exercise.id,
    name: "Owner preset",
  });
  assert.ok(presetCreation.ok);
  const preset = presetCreation.data;
  setRequestCookie(memberCookie);
  assert.deepEqual(await getExercisePresets(exercise.id), []);
  await deleteExercisePreset(preset.id);
  setRequestCookie(ownerCookie);
  assert.deepEqual(
    (await getExercisePresets(exercise.id)).map(({ id }) => id),
    [preset.id]
  );
  await deleteExercisePreset(preset.id);
  assert.deepEqual(await getExercisePresets(exercise.id), []);
});

test("a preview cannot be opened by a stranger or use another exercise's saved version", async () => {
  const { initializeExercisePreview } = await import("@/app/actions/sandbox");
  const { saveGenerationPreview } = await import("@/lib/exercises/generations");
  const [first, second] = await database
    .insert(schema.exercises)
    .values([
      {
        creatorId: ownerId,
        displayName: "First preview",
        slug: "first-preview",
      },
      {
        creatorId: ownerId,
        displayName: "Second preview",
        slug: "second-preview",
      },
    ])
    .returning();
  const [generation] = await database
    .insert(schema.exerciseChatGeneration)
    .values({
      codeBlobKey: "generations/not-used.zip",
      exerciseId: second.id,
      prompt: "Preview fixture",
      status: "COMPLETED",
      userId: ownerId,
    })
    .returning();
  const previewName = `auth-integration-exercise-preview-${generation.id}-12345678`;
  setRequestCookie(memberCookie);
  assert.equal(await saveGenerationPreview(generation.id, previewName), null);
  const foreign = await initializeExercisePreview(second.id, generation.id);
  assert.equal(foreign.ok, false);
  assert.equal(foreign.error.code, "auth.FORBIDDEN");
  setRequestCookie(ownerCookie);
  const wrongCheckpoint = await initializeExercisePreview(
    first.id,
    generation.id
  );
  assert.equal(wrongCheckpoint.ok, false);
  assert.equal(wrongCheckpoint.error.code, "exercise.CHECKPOINT_NOT_FOUND");
  assert.equal(
    await saveGenerationPreview(generation.id, `foreign-${previewName}`),
    null
  );
  const saved = await saveGenerationPreview(generation.id, previewName);
  assert.deepEqual(saved, {
    ...generation,
    sandboxId: previewName,
    updatedAt: saved?.updatedAt,
  });
});

test("functional review emits a correlated failure after the HTTP response", async (t) => {
  const { APPROVED_BRIEF_HEADING } =
    await import("@/lib/ai/agents/common/exercise-brief");
  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: ownerId,
      displayName: "Synthetic review",
      slug: "synthetic-review",
    })
    .returning();
  const [generation] = await database
    .insert(schema.exerciseChatGeneration)
    .values({
      codeBlobKey: "synthetic/checkpoint.zip",
      exerciseId: exercise.id,
      prompt: `${APPROVED_BRIEF_HEADING}\n\nPrivate synthetic review brief`,
      status: "COMPLETED",
      userId: ownerId,
    })
    .returning();

  const reviewerPath = require.resolve("./lib/ai/agents/reviewer/agent.ts");
  const evidencePath = require.resolve("./lib/ai/agents/reviewer/evidence.ts");
  for (const path of [reviewerPath, evidencePath]) {
    if (!Object.hasOwn(require.cache, path)) {
      require.cache[path] = undefined;
      t.after(() => {
        Reflect.deleteProperty(require.cache, path);
      });
    }
  }
  t.mock.property(
    require.cache,
    reviewerPath,
    Object.assign(new Module(reviewerPath), {
      exports: {
        runCheckpointReview: () =>
          Promise.reject(
            Object.assign(new Error("Private provider failure"), {
              response: new Response("Private upstream body", { status: 503 }),
            })
          ),
      },
      loaded: true,
    })
  );
  t.mock.property(
    require.cache,
    evidencePath,
    Object.assign(new Module(evidencePath), {
      exports: {
        getReviewBlobCredentials: () =>
          Promise.resolve({
            oidcToken: "fixture-token",
            storeId: "store_fixture",
          }),
        removeReviewScreenshots: () => Promise.resolve(),
      },
      loaded: true,
    })
  );

  const { POST } =
    await import("@/app/api/functional-reviews/[generationId]/route");
  const events: WideEvent[] = [];
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (
        event.operation === "review.start" ||
        event.operation === "review.run"
      ) {
        events.push(event);
      }
    })
  );
  const callbacks: (() => unknown)[] = [];
  deferredAfter = callbacks;
  t.after(() => {
    deferredAfter = undefined;
  });
  const response = await POST(
    new Request(
      `http://localhost:3000/api/functional-reviews/${generation.id}`,
      {
        headers: { "content-type": "application/json", cookie: ownerCookie },
        method: "POST",
      }
    ),
    { params: Promise.resolve({ generationId: String(generation.id) }) }
  );
  assert.equal(response.status, 202);
  assert.equal(events.length, 1);
  assert.equal(events[0].outcome, "accepted");
  const [afterResponse] = callbacks;
  assert.ok(afterResponse);
  await afterResponse();

  assert.equal(events.length, 2);
  const [parent, child] = events;
  assert.equal(child._parentRequestId, parent.requestId);
  assert.equal(child.reviewId, parent.reviewId);
  assert.equal(child.stage, "browser");
  assert.equal(child.outcome, "failed");
  assert.deepEqual(child.errorCause, { status: 503, type: "upstream_http" });
  assert.match(JSON.stringify(child.error), /at .*auth-security\.test\.ts/u);
  assert.doesNotMatch(
    JSON.stringify(events),
    /Private provider failure|Private upstream body|Private synthetic review brief|fixture-token/u
  );
  const persisted = await database.query.exerciseFunctionalReviews.findFirst({
    where: eq(schema.exerciseFunctionalReviews.generationId, generation.id),
  });
  assert.equal(persisted?.status, "failed");
});

test("requirements drafts persist messages and are private to their creator", async () => {
  const { createRequirementDraft } = await import("@/app/actions/exercises");
  const {
    findRequirementDraft,
    linkRequirementDraftToExercise,
    listRequirementDrafts,
    saveRequirementDraftTurn,
    saveRequirementDraftResponse,
  } = await import("@/lib/exercises/requirement-drafts");
  setRequestCookie();
  assert.equal((await createRequirementDraft("Private idea")).ok, false);
  setRequestCookie(ownerCookie);
  assert.equal((await createRequirementDraft(" ")).ok, false);
  const creation = await createRequirementDraft("An attention exercise");
  assert.ok(creation.ok);
  const { id } = creation.data;
  const initial = await findRequirementDraft(id, ownerId);
  assert.ok(initial);
  assert.equal(initial.revision, 0);
  assert.equal(initial.messages[0].parts[0].type, "text");
  assert.ok(
    (await listRequirementDrafts(ownerId)).some((draft) => draft.id === id)
  );
  const memberUser = await localAuth.api.getSession({
    headers: new Headers({ cookie: memberCookie }),
    query: { disableCookieCache: true },
  });
  assert.ok(memberUser);
  assert.equal(await findRequirementDraft(id, memberUser.user.id), undefined);
  assert.ok(
    !(await listRequirementDrafts(memberUser.user.id)).some(
      (draft) => draft.id === id
    )
  );
  assert.equal(
    await saveRequirementDraftTurn({
      creatorId: memberUser.user.id,
      id,
      messages: [],
      revision: 0,
    }),
    undefined
  );

  const claimed = await saveRequirementDraftTurn({
    creatorId: ownerId,
    id,
    messages: initial.messages,
    revision: 0,
  });
  assert.equal(claimed?.revision, 1);
  const messages: ExerciseRefinementMessage[] = [
    ...initial.messages,
    {
      id: "saved-question",
      parts: [
        { type: "step-start" },
        {
          input: { question: "How long?" },
          state: "input-available",
          toolCallId: "question-1",
          type: "tool-askUserQuestion",
        },
      ],
      role: "assistant",
    },
  ];
  await saveRequirementDraftResponse({
    creatorId: ownerId,
    id,
    messages,
    revision: 1,
  });
  assert.deepEqual(
    (await findRequirementDraft(id, ownerId))?.messages,
    messages
  );
  assert.equal(
    await saveRequirementDraftTurn({
      creatorId: ownerId,
      id,
      messages: [],
      revision: 0,
    }),
    undefined
  );
  assert.deepEqual(
    (await findRequirementDraft(id, ownerId))?.messages,
    messages
  );
  await assert.rejects(
    saveRequirementDraftResponse({
      creatorId: memberUser.user.id,
      id,
      messages: [],
      revision: 1,
    })
  );

  const answered: ExerciseRefinementMessage[] = [
    messages[0],
    {
      ...messages[1],
      parts: [
        {
          input: { question: "How long?" },
          output: { selected: ["Two minutes"] },
          state: "output-available",
          toolCallId: "question-1",
          type: "tool-askUserQuestion",
        },
      ],
    },
  ];
  assert.equal(
    (
      await saveRequirementDraftTurn({
        creatorId: ownerId,
        id,
        messages: answered,
        revision: 1,
      })
    )?.revision,
    2
  );
  await assert.rejects(
    saveRequirementDraftResponse({
      creatorId: ownerId,
      id,
      messages,
      revision: 1,
    })
  );
  assert.deepEqual(
    (await findRequirementDraft(id, ownerId))?.messages,
    answered
  );

  const [exercise] = await database
    .insert(schema.exercises)
    .values({
      creatorId: ownerId,
      displayName: "Draft exercise",
      slug: "draft-exercise",
    })
    .returning({ id: schema.exercises.id });
  await linkRequirementDraftToExercise(id, memberUser.user.id, exercise.id);
  assert.equal(
    (await findRequirementDraft(id, ownerId))?.createdExerciseId,
    null
  );
  await linkRequirementDraftToExercise(id, ownerId, exercise.id);
  assert.equal(
    (await findRequirementDraft(id, ownerId))?.createdExerciseId,
    exercise.id
  );
  assert.ok(
    !(await listRequirementDrafts(ownerId)).some((draft) => draft.id === id)
  );
  assert.equal(
    await saveRequirementDraftTurn({
      creatorId: ownerId,
      id,
      messages: [],
      revision: 2,
    }),
    undefined
  );
});

test("requirements API rejects anonymous requests, foreign drafts, and stale revisions before calling the agent", async () => {
  const { createRequirementDraft } = await import("@/app/actions/exercises");
  const { POST } = await import("@/app/api/exercise-refinement/route");
  const { findRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  setRequestCookie(ownerCookie);
  const creation = await createRequirementDraft("Private requirements");
  assert.ok(creation.ok);
  const { id } = creation.data;
  const draft = await findRequirementDraft(id, ownerId);
  assert.ok(draft);
  const { NextRequest } = await import("next/server");
  const request = (
    cookie: string,
    revision: number,
    messages = draft.messages
  ) =>
    new NextRequest("http://localhost:3000/api/exercise-refinement", {
      body: JSON.stringify({ draftId: id, messages, revision }),
      headers: { "content-type": "application/json", cookie },
      method: "POST",
    });
  const cases = [
    { code: "auth.SESSION_REQUIRED", cookie: "", revision: 0, status: 401 },
    {
      code: "exercise.DRAFT_NOT_FOUND",
      cookie: memberCookie,
      revision: 0,
      status: 404,
    },
    {
      code: "exercise.DRAFT_CONFLICT",
      cookie: ownerCookie,
      messages: [
        {
          id: "long-prompt",
          parts: [{ text: "x".repeat(250_001), type: "text" }],
          role: "user",
        },
      ] satisfies ExerciseRefinementMessage[],
      revision: 99,
      status: 409,
    },
  ];
  await Promise.all(
    cases.map(async ({ code, cookie, messages, revision, status }) => {
      const response = await POST(request(cookie, revision, messages));
      assert.equal(response.status, status);
      z.strictObject({
        error: z.strictObject({ code: z.literal(code), requestId: z.uuid() }),
      }).parse(await response.json());
    })
  );
  assert.equal((await findRequirementDraft(id, ownerId))?.revision, 0);
});

function refinementRequest(draftId: string, cookie: string, prompt: string) {
  return new Request(
    "http://localhost:3000/api/exercise-refinement?private=query-secret",
    {
      body: JSON.stringify({
        draftId,
        messages: [
          {
            id: "prompt",
            parts: [{ text: prompt, type: "text" }],
            role: "user",
          },
        ],
        revision: 0,
      }),
      headers: { cookie, "x-request-id": "untrusted-client-id" },
      method: "POST",
    }
  );
}

test(
  "refinement keeps concurrent stream outcomes and AI metadata on their own request",
  { timeout: 5000 },
  async (t) => {
    const { createRequirementDraft } = await import("@/app/actions/exercises");
    const { POST } = await import("@/app/api/exercise-refinement/route");
    const { config } = await import("@/lib/config");
    const { findRequirementDraft } =
      await import("@/lib/exercises/requirement-drafts");

    setRequestCookie(ownerCookie);
    const first = await createRequirementDraft("First synthetic draft");
    setRequestCookie(memberCookie);
    const second = await createRequirementDraft("Second synthetic draft");
    assert.ok(first.ok && second.ok);

    const previousApiKey = process.env.AI_GATEWAY_API_KEY;
    process.env.AI_GATEWAY_API_KEY = "synthetic-gateway-test";
    t.after(() => {
      if (previousApiKey === undefined) {
        delete process.env.AI_GATEWAY_API_KEY;
      } else {
        process.env.AI_GATEWAY_API_KEY = previousApiKey;
      }
    });
    const gatewayFetch = t.mock.method(
      globalThis,
      "fetch",
      async (...[input, init]: Parameters<typeof fetch>) => {
        const request = new Request(input, init);
        assert.equal(
          request.url,
          "https://ai-gateway.vercel.sh/v4/ai/language-model"
        );
        assert.equal(
          request.headers.get("ai-language-model-id"),
          config.AI_REQUIREMENTS_MODEL
        );
        const chunks: LanguageModelV4StreamPart[] = (
          await request.text()
        ).includes("Fail this turn")
          ? [
              {
                error: "synthetic provider body that must stay private",
                type: "error",
              },
            ]
          : [
              { id: "answer", type: "text-start" },
              { delta: "Synthetic answer", id: "answer", type: "text-delta" },
              { id: "answer", type: "text-end" },
              {
                finishReason: { raw: undefined, unified: "stop" },
                type: "finish",
                usage: {
                  inputTokens: {
                    cacheRead: undefined,
                    cacheWrite: undefined,
                    noCache: 3,
                    total: 3,
                  },
                  outputTokens: { reasoning: undefined, text: 10, total: 10 },
                },
              },
            ];
        return new Response(
          chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
          {
            headers: { "content-type": "text/event-stream" },
          }
        );
      }
    );

    t.after(await enableDiagnosticsChannel());
    const events: WideEvent[] = [];
    const errorOutput: unknown[][] = [];
    t.mock.method(console, "error", (...args: unknown[]) => {
      errorOutput.push(args);
    });
    const finished = Promise.withResolvers<undefined>();
    t.after(
      await subscribeToWideEvents((event) => {
        if (event.operation === "exercise.refine") {
          events.push(event);
          if (events.length === 2) {
            finished.resolve(undefined);
          }
        }
      })
    );
    const [success, failure] = await Promise.all([
      POST(refinementRequest(first.data.id, ownerCookie, "Complete this turn")),
      POST(refinementRequest(second.data.id, memberCookie, "Fail this turn")),
    ]);
    assert.equal(success.status, 200);
    assert.equal(failure.status, 200);
    assert.equal(failure.headers.get("x-draft-revision"), "1");
    const [answer, error] = await Promise.all([success.text(), failure.text()]);
    assert.match(answer, /Synthetic answer/u);
    assert.equal(gatewayFetch.mock.callCount(), 2);
    assert.match(error, /exercise\.REFINEMENT_FAILED/u);
    assert.doesNotMatch(error, /synthetic provider body/u);
    await finished.promise;

    const completed = events.find((event) => event.userId === ownerId);
    const failed = events.find((event) => event.userId === memberId);
    assert.ok(completed && failed);
    assert.equal(events.length, 2);
    assert.equal(completed.outcome, "completed");
    assert.equal(failed.outcome, "failed");
    assert.equal(failed.errorCode, "exercise.REFINEMENT_FAILED");
    assert.equal(failed.status, 200);
    assert.notEqual(completed.requestId, failed.requestId);
    assert.match(JSON.stringify(completed.ai), /"totalTokens":13/u);
    assert.doesNotMatch(
      JSON.stringify(events),
      /synthetic provider body|Complete this turn|Fail this turn|Synthetic answer|untrusted-client-id|query-secret/u
    );
    assert.doesNotMatch(
      errorOutput.flat().map(String).join("\n"),
      /synthetic provider body/u
    );
    assert.equal(
      (await findRequirementDraft(first.data.id, ownerId))?.messages.length,
      2
    );
    assert.equal(
      (await findRequirementDraft(second.data.id, memberId))?.messages.length,
      1
    );
  }
);

test("the route boundary keeps logger context across awaits and preserves the stream", async (t) => {
  const { useLogger } = await import("@/lib/logs/evlog");
  const { withAppRoute } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "test.stream") {
        logged.resolve(event);
      }
    })
  );
  const response = new Response("data: example\n\n", {
    headers: { "content-type": "text/event-stream", "x-draft-revision": "1" },
  });
  const handler = withAppRoute(
    "test.stream",
    async (_request, { params }: { params: Promise<{ draftId: string }> }) => {
      const { draftId } = await params;
      assert.equal(draftId, "draft-1");
      useLogger().set({ draftId });
      return response;
    }
  );
  const result = await handler(
    new Request(
      "http://localhost:3000/api/drafts/draft-1?private=query-secret",
      {
        headers: { cookie: ownerCookie },
      }
    ),
    { params: Promise.resolve({ draftId: "draft-1" }) }
  );
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("x-draft-revision"), "1");
  assert.equal(await result.text(), "data: example\n\n");
  const event = await logged.promise;
  assert.equal(event.path, "/api/drafts/draft-1");
  assert.equal(event.draftId, "draft-1");
});

test("a transport failure keeps the original SSE status in the wide event", async (t) => {
  const { withAppRoute } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "test.transport") {
        logged.resolve(event);
      }
    })
  );
  const stream = new ReadableStream({
    start(controller) {
      controller.error(new Error("private-transport-error"));
    },
  });
  const handler = withAppRoute("test.transport", () =>
    Promise.resolve(
      new Response(stream, { headers: { "content-type": "text/event-stream" } })
    )
  );
  const response = await handler(new Request("http://localhost:3000/api/test"));
  assert.equal(response.status, 200);
  await assert.rejects(response.text(), /private-transport-error/u);

  const event = await logged.promise;
  assert.equal(event.status, 200);
  assert.equal(event.outcome, "failed");
  assert.equal(event.errorCode, "common.INTERNAL_ERROR");
  assert.match(JSON.stringify(event.error), /at .*auth-security\.test\.ts/u);
  assert.doesNotMatch(JSON.stringify(event), /private-transport-error/u);
});

test("API failures log stack frames without the exception message or URL tokens", async (t) => {
  const { withAppRoute } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "test.failure") {
        logged.resolve(event);
      }
    })
  );
  const handler = withAppRoute("test.failure", () =>
    Promise.reject(
      new Error("private-exception\n    at private-message (/secret:1:1)")
    )
  );
  const response = await handler(
    new Request(
      "http://localhost:3000/api/auth/reset-password/private-reset-token?private=query-secret"
    )
  );
  assert.equal(response.status, 500);
  const event = await logged.promise;
  assert.equal(event.path, "/api/auth/reset-password/[token]");
  assert.match(JSON.stringify(event.error), /at .*auth-security\.test\.ts/u);
  assert.doesNotMatch(
    JSON.stringify(event),
    /private-reset-token|query-secret|private-exception|private-message/u
  );
  assert.deepEqual(await response.json(), {
    error: { code: "common.INTERNAL_ERROR", requestId: event.requestId },
  });
});

test("the framework error reporter keeps stack frames and masks share tokens", async (t) => {
  const { reportRequestError } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "next.request_error") {
        logged.resolve(event);
      }
    })
  );
  await reportRequestError(
    new Error("private-render-exception"),
    {
      headers: {},
      method: "GET",
      path: "/s/private-share-token?q=private-query",
    },
    {
      revalidateReason: undefined,
      routePath: "/s/[token]",
      routeType: "render",
      routerKind: "App Router",
    }
  );
  const event = await logged.promise;
  assert.equal(event.path, "/s/[token]");
  assert.equal(event.source, "render");
  assert.match(JSON.stringify(event.error), /at .*auth-security\.test\.ts/u);
  assert.doesNotMatch(
    JSON.stringify(event),
    /private-render-exception|private-share-token|private-query/u
  );
});

test("revoked sessions are rejected even with an unexpired cookie cache", async () => {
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
