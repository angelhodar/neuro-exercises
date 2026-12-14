import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { betterAuth } from "better-auth";
import { verifyPassword } from "better-auth/crypto";
import { e2eIdentities, e2eSetupSchema } from "@/lib/e2e/fixtures";
import { setupDatabase } from "@/tests/support/integration/database";
import { mockServerConfig } from "@/tests/support/mock-server-config";

const token = "isolated-e2e-endpoint-token-at-least-32-characters";
const namespace = "preview-endpoint-tests";
const { postgres } = setupDatabase();
let DELETE: typeof import("@/app/api/e2e/cleanup/route").DELETE;
let POST: typeof import("@/app/api/e2e/setup/route").POST;
let access: typeof import("@/lib/e2e/access");
let configModule: Awaited<ReturnType<typeof mockServerConfig>>;

function request(runId: string, body?: unknown) {
  return new Request("http://localhost:3000/api/e2e/setup", {
    body: JSON.stringify(body === undefined ? { runId } : body),
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    method: "POST",
  });
}

function authorizeFixture() {
  return access.authorizeE2E(request(randomUUID()));
}

before(async () => {
  process.env.E2E_TOKEN = token;
  process.env.SANDBOX_NAMESPACE = namespace;
  process.env.VERCEL_ENV = "preview";
  configModule = await mockServerConfig();
  ({ DELETE } = await import("@/app/api/e2e/cleanup/route"));
  ({ POST } = await import("@/app/api/e2e/setup/route"));
  access = await import("@/lib/e2e/access");
});

test("fixture endpoints are disabled by default and in production, including with a valid token", (t) => {
  const previewConfig = configModule.config;
  const synthetic = e2eIdentities(randomUUID(), namespace, token).professional
    .id;
  assert.equal(access.isFixtureUser(synthetic), true);
  assert.equal(access.isFixtureUser("ordinary-user"), false);
  t.mock.property(configModule, "config");
  for (const overrides of [
    { VERCEL_ENV: "production" },
    { VERCEL_ENV: "development" },
    { E2E_TOKEN: undefined },
    { E2E_TOKEN: "" },
    { E2E_TOKEN: "short" },
    { SANDBOX_NAMESPACE: "production" },
    { DATABASE_URL: undefined },
  ]) {
    configModule.config = { ...previewConfig, ...overrides };
    assert.equal(access.getE2ERateLimitRules(), undefined);
    assert.equal(access.isFixtureUser(synthetic), false);
    assert.throws(authorizeFixture, {
      code: "fixture.NOT_AVAILABLE",
      status: 404,
    });
  }
  configModule.config = previewConfig;
  t.mock.property(process, "env", { ...process.env, NODE_ENV: "production" });
  assert.doesNotThrow(
    authorizeFixture,
    "a deployed preview uses production-mode Next.js"
  );
});

test("an E2E preview admits a parallel sign-in burst but still limits it", async () => {
  process.env.BETTER_AUTH_SECRET = "isolated-preview-rate-limit-test-secret";
  const { auth } = await import("@/lib/auth/auth.server");
  const origin = "http://localhost:3000";
  const preview = betterAuth({
    ...auth.options,
    baseURL: origin,
    logger: { disabled: true },
    plugins: [],
    rateLimit: { ...auth.options.rateLimit, enabled: true },
  });
  // Invalid bodies reach the limiter without hashing passwords or creating sessions.
  const responses = await Promise.all(
    Array.from({ length: 21 }, () =>
      preview.handler(
        new Request(`${origin}/api/auth/sign-in/email`, {
          body: "{}",
          headers: {
            "content-type": "application/json",
            origin,
            "x-forwarded-for": "192.0.2.12",
          },
          method: "POST",
        })
      )
    )
  );
  assert.equal(responses.filter(({ status }) => status === 400).length, 20);
  assert.equal(responses.filter(({ status }) => status === 429).length, 1);
});

test("authentication and strict run validation happen before fixture writes", async () => {
  const anonymous = new Request("http://localhost:3000/api/e2e/setup", {
    method: "POST",
  });
  assert.equal((await POST(anonymous)).status, 401);
  assert.equal(
    (await DELETE(new Request(anonymous.url, { method: "DELETE" }))).status,
    401
  );
  const wrong = request(randomUUID());
  wrong.headers.set("authorization", "Bearer wrong-token");
  assert.equal((await POST(wrong)).status, 401);
  const runId = randomUUID();
  assert.equal(
    (await POST(request(runId, { role: "admin", runId }))).status,
    400
  );
  assert.equal(
    (await DELETE(request(runId, { runId, userId: "human" }))).status,
    400
  );
  assert.equal((await DELETE(request(runId, { all: true }))).status, 400);
  assert.equal((await POST(request("invalid"))).status, 400);
  assert.equal(
    (await POST(request(runId, { runId, withMedia: [{ id: 1 }] }))).status,
    400
  );
  assert.equal((await postgres.query("SELECT id FROM users")).rows.length, 0);
});

async function storedImageIds() {
  const { rows } = await postgres.query<{ id: number }>(
    "SELECT id FROM medias ORDER BY id"
  );
  return rows.map((row) => row.id);
}

test("exercise images are opt-in, stable across setup retries and isolated by run", async () => {
  const first = randomUUID();
  const second = randomUUID();
  async function setup(runId: string) {
    const response = await POST(request(runId, { runId, withMedia: true }));
    assert.equal(response.status, 200);
    const { media } = e2eSetupSchema.parse(await response.json());
    assert.ok(media);
    return media.toSorted((a, b) => a.id - b.id);
  }
  const images = await setup(first);
  assert.deepEqual(await setup(first), images);
  const others = await setup(second);
  const tags = new Set(images.flatMap((image) => image.tags));
  assert.equal(tags.size, 2);
  assert.ok(
    others.every((image) => image.tags?.every((tag) => !tags.has(tag)))
  );
  assert.deepEqual(
    await storedImageIds(),
    [...images, ...others].map((image) => image.id)
  );
  assert.equal((await DELETE(request(first))).status, 200);
  assert.deepEqual(
    await storedImageIds(),
    others.map((image) => image.id)
  );
  assert.equal((await DELETE(request(first))).status, 200);
  assert.equal((await DELETE(request(second))).status, 200);
  assert.deepEqual(await storedImageIds(), []);
});

test("setup works with an empty catalog and retries never overwrite synthetic credentials", async () => {
  const runId = randomUUID();
  const identities = e2eIdentities(runId, namespace, token);
  const response = await POST(request(runId));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { ...identities, runId });
  const credentials = await postgres.query<{ password: string; role: string }>(
    "SELECT a.password, u.role FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.id = $1",
    [identities.professional.id]
  );
  assert.equal(credentials.rows[0].role, "user");
  assert.equal(
    await verifyPassword({
      hash: credentials.rows[0].password,
      password: identities.professional.password,
    }),
    true
  );
  assert.equal((await POST(request(runId))).status, 200);
  const retried = await postgres.query<{ password: string }>(
    "SELECT password FROM accounts WHERE user_id = $1",
    [identities.professional.id]
  );
  assert.equal(retried.rows[0].password, credentials.rows[0].password);
  await DELETE(request(runId));
});

test("changed or promoted synthetic accounts are never overwritten or deleted", async () => {
  const runId = randomUUID();
  assert.equal((await POST(request(runId))).status, 200);
  const { id } = e2eIdentities(runId, namespace, token).professional;
  await postgres.query("UPDATE users SET role = 'admin' WHERE id = $1", [id]);
  try {
    assert.equal((await POST(request(runId))).status, 409);
    assert.equal((await DELETE(request(runId))).status, 200);
    const preserved = await postgres.query<{ role: string }>(
      "SELECT role FROM users WHERE id = $1",
      [id]
    );
    assert.equal(preserved.rows[0].role, "admin");
  } finally {
    await postgres.query("UPDATE users SET role = 'user' WHERE id = $1", [id]);
    await DELETE(request(runId));
  }
});

test("account insertion failures do not leave partially provisioned users", async () => {
  const runId = randomUUID();
  const { professional, stranger } = e2eIdentities(runId, namespace, token);
  await postgres.exec(
    "CREATE FUNCTION refuse_fixture_account() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$; CREATE TRIGGER refuse_fixture_account BEFORE INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION refuse_fixture_account();"
  );
  try {
    assert.equal((await POST(request(runId))).status, 409);
    assert.equal(
      (
        await postgres.query("SELECT id FROM users WHERE id IN ($1, $2)", [
          professional.id,
          stranger.id,
        ])
      ).rows.length,
      0
    );
  } finally {
    await postgres.exec(
      "DROP TRIGGER refuse_fixture_account ON accounts; DROP FUNCTION refuse_fixture_account();"
    );
  }
});

test("cleanup removes only the selected run's owned records and is idempotent", async () => {
  const first = randomUUID();
  const second = randomUUID();
  await POST(request(first));
  await POST(request(second));
  const firstUser = e2eIdentities(first, namespace, token).professional;
  const secondUser = e2eIdentities(second, namespace, token).professional;
  await postgres.exec(
    "INSERT INTO users (id, email, name, role) VALUES ('human', 'e2e-human@example.invalid', 'Human', 'user')"
  );
  await postgres.exec(
    "INSERT INTO exercises (slug, display_name) VALUES ('shared-exercise', 'Shared exercise')"
  );
  await postgres.query(
    "INSERT INTO organizations (id, slug, name, creator_id) VALUES ('first-org', 'first-org', 'First org', $1), ('second-org', 'second-org', 'Second org', $2), ('shared-org', 'shared-org', 'Shared org', 'human'), ('legacy-org', 'legacy-org', 'Legacy org', NULL)",
    [firstUser.id, secondUser.id]
  );
  await postgres.query(
    "INSERT INTO members (id, organization_id, user_id, role) VALUES ('first-membership', 'first-org', $1, 'owner'), ('shared-membership', 'shared-org', $1, 'member')",
    [firstUser.id]
  );
  await postgres.query(
    "INSERT INTO patients (creator_id, first_name, last_name) VALUES ($1, 'Synthetic', 'First'), ($2, 'Synthetic', 'Second'), ('human', 'Human', 'Patient')",
    [firstUser.id, secondUser.id]
  );
  await postgres.query(
    "INSERT INTO exercise_templates (creator_id, title) VALUES ($1, 'Synthetic template')",
    [firstUser.id]
  );
  await postgres.query(
    "INSERT INTO exercise_config_presets (creator_id, exercise_id, name, config) SELECT $1, id, 'Synthetic preset', '{}' FROM exercises LIMIT 1",
    [firstUser.id]
  );
  await postgres.query(
    "INSERT INTO exercises (slug, display_name, creator_id) VALUES ($1, 'Synthetic generated exercise', $2)",
    [`generated-${first}`, firstUser.id]
  );
  await postgres.query(
    "INSERT INTO sessions (id, token, expires_at, user_id) VALUES ('fixture-session', 'fixture-session-token', now() + interval '1 day', $1)",
    [firstUser.id]
  );
  assert.equal((await DELETE(request(randomUUID()))).status, 200);
  assert.equal(
    (await postgres.query("SELECT id FROM patients")).rows.length,
    3
  );
  assert.equal((await DELETE(request(first))).status, 200);
  const remaining = await postgres.query<{ creator_id: string }>(
    "SELECT creator_id FROM patients ORDER BY creator_id"
  );
  assert.deepEqual(
    remaining.rows.map((row) => row.creator_id).toSorted(),
    ["human", secondUser.id].toSorted()
  );
  assert.equal(
    (await postgres.query("SELECT id FROM sessions")).rows.length,
    0
  );
  assert.equal(
    (await postgres.query("SELECT id FROM exercise_templates")).rows.length,
    0
  );
  assert.equal(
    (await postgres.query("SELECT id FROM exercise_config_presets")).rows
      .length,
    0
  );
  assert.deepEqual((await postgres.query("SELECT slug FROM exercises")).rows, [
    { slug: "shared-exercise" },
  ]);
  assert.deepEqual(
    (await postgres.query("SELECT id FROM organizations ORDER BY id")).rows,
    [{ id: "legacy-org" }, { id: "second-org" }, { id: "shared-org" }]
  );
  assert.equal((await postgres.query("SELECT id FROM members")).rows.length, 0);
  assert.equal((await DELETE(request(first))).status, 200);
  await DELETE(request(second));
});

test("a different namespace cannot clean copied test identities", async (t) => {
  const runId = randomUUID();
  await POST(request(runId));
  const { id } = e2eIdentities(runId, namespace, token).professional;
  const override = t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "preview-other",
  });
  try {
    assert.equal((await DELETE(request(runId))).status, 200);
    assert.equal(
      (await postgres.query("SELECT id FROM users WHERE id = $1", [id])).rows
        .length,
      1
    );
  } finally {
    override.mock.restore();
    await DELETE(request(runId));
  }
});

test("cleanup rolls back exercise and organization deletions when deleting an account fails", async () => {
  const runId = randomUUID();
  await POST(request(runId));
  const { id } = e2eIdentities(runId, namespace, token).professional;
  const slug = `rollback-${runId}`;
  await postgres.query(
    "INSERT INTO exercises (slug, display_name, creator_id) VALUES ($1, 'Rollback fixture', $2)",
    [slug, id]
  );
  await postgres.query(
    "INSERT INTO organizations (id, slug, name, creator_id) VALUES ($1, $1, 'Rollback fixture', $2)",
    [slug, id]
  );
  await postgres.exec(
    "CREATE FUNCTION refuse_fixture_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$; CREATE TRIGGER refuse_fixture_delete BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION refuse_fixture_delete();"
  );
  try {
    assert.equal((await DELETE(request(runId))).status, 500);
    assert.equal(
      (await postgres.query("SELECT id FROM exercises WHERE slug = $1", [slug]))
        .rows.length,
      1
    );
    assert.equal(
      (
        await postgres.query("SELECT id FROM organizations WHERE id = $1", [
          slug,
        ])
      ).rows.length,
      1
    );
    assert.equal(
      (await postgres.query("SELECT id FROM users WHERE id = $1", [id])).rows
        .length,
      1
    );
  } finally {
    await postgres.exec(
      "DROP TRIGGER refuse_fixture_delete ON users; DROP FUNCTION refuse_fixture_delete();"
    );
    await DELETE(request(runId));
  }
});
