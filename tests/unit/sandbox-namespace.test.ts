import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import type { TestContext } from "node:test";
import { mockServerConfig } from "@/tests/support/mock-server-config";

const DERIVED_NAMESPACE = /^preview-[a-f0-9]{16}$/;
const MISSING_METADATA = /requires VERCEL_PROJECT_ID/;
const INVALID_NAMESPACE = /SANDBOX_NAMESPACE/;

let configModule: Awaited<ReturnType<typeof mockServerConfig>>;
let identity: typeof import("@/lib/sandbox/identity");
let authorizeE2E: typeof import("@/lib/e2e/access").authorizeE2E;

before(async () => {
  configModule = await mockServerConfig();
  identity = await import("@/lib/sandbox/identity");
  ({ authorizeE2E } = await import("@/lib/e2e/access"));
});

after(() => mock.restoreAll());

function previewConfig(t: TestContext) {
  const fixture = {
    ...configModule.config,
    SANDBOX_NAMESPACE: "",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "feature/authoring",
    VERCEL_PROJECT_ID: "prj-test",
  };
  t.mock.property(configModule, "config", fixture);
  return fixture;
}

test("preview namespace is bounded and stable across redeployments and PR creation", (t) => {
  const fixture = previewConfig(t);
  const { assertWorkspaceIdentity, getSandboxNamespace, getWorkspaceIdentity } =
    identity;
  const namespace = getSandboxNamespace();
  assert.match(namespace, DERIVED_NAMESPACE);
  assert.equal(namespace.length, 24);
  const workspace = getWorkspaceIdentity(1);
  fixture.VERCEL_GIT_COMMIT_SHA = "new-sha";
  t.mock.property(process, "env", {
    ...process.env,
    VERCEL_DEPLOYMENT_ID: "dpl-new",
    VERCEL_GIT_PULL_REQUEST_ID: "42",
    VERCEL_URL: "new-deployment.vercel.app",
  });
  assert.equal(getSandboxNamespace(), namespace);
  assert.deepEqual(assertWorkspaceIdentity(workspace, 1), workspace);
});

test("preview namespaces distinguish projects and exact branch names", (t) => {
  const fixture = previewConfig(t);
  const namespaces = new Set<string>();
  for (const project of ["prj-test", "prj-other"]) {
    for (const branch of [
      "feature/authoring",
      "feature-authoring",
      "Feature/authoring",
    ]) {
      fixture.VERCEL_PROJECT_ID = project;
      fixture.VERCEL_GIT_COMMIT_REF = branch;
      namespaces.add(identity.getSandboxNamespace());
    }
  }
  assert.equal(namespaces.size, 6);
});

test("preview derivation fails closed when metadata is missing", (t) => {
  const fixture = previewConfig(t);
  for (const key of ["VERCEL_PROJECT_ID", "VERCEL_GIT_COMMIT_REF"] as const) {
    for (const value of [undefined, "", " "]) {
      configModule.config = { ...fixture, [key]: value };
      assert.throws(identity.getSandboxNamespace, MISSING_METADATA);
    }
  }
});

test("explicit namespaces retain validation and non-preview environments require them", (t) => {
  const fixture = previewConfig(t);
  const { getSandboxNamespace } = identity;
  fixture.SANDBOX_NAMESPACE = "preview-existing";
  assert.equal(getSandboxNamespace(), "preview-existing");
  assert.throws(
    () => getSandboxNamespace("Invalid Namespace"),
    INVALID_NAMESPACE
  );
  for (const environment of ["production", "development", ""]) {
    fixture.VERCEL_ENV = environment;
    fixture.SANDBOX_NAMESPACE = "";
    assert.throws(getSandboxNamespace, INVALID_NAMESPACE);
    fixture.SANDBOX_NAMESPACE = "fixed-environment";
    assert.equal(getSandboxNamespace(), "fixed-environment");
  }
});

test("fixture authorization accepts an automatically derived preview namespace", (t) => {
  const fixture = previewConfig(t);
  const token = "synthetic-preview-token-at-least-32-characters";
  fixture.DATABASE_URL = "postgresql://test:test@localhost/test";
  fixture.E2E_TOKEN = token;
  const access = authorizeE2E(
    new Request("https://preview.example/api/e2e/setup", {
      headers: { authorization: `Bearer ${token}` },
    })
  );
  assert.ok(!(access instanceof Response));
  assert.equal(access.namespace, identity.getSandboxNamespace());
});

const WRONG_WORKSPACE = /legacy or different/;
test("namespace is mandatory, validated without lossy normalization and bounded", (t) => {
  const { getPreviewSandboxName, getSandboxNamespace } = identity;
  for (const value of [
    "",
    "Production",
    " preview ",
    "../prod",
    "-prod",
    "prod-",
    "a".repeat(25),
  ]) {
    assert.throws(() => getSandboxNamespace(value), INVALID_NAMESPACE);
  }
  assert.equal(getSandboxNamespace("preview-pr-31"), "preview-pr-31");
  assert.equal(getSandboxNamespace("a"), "a");
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "a".repeat(24),
  });
  assert.ok(getPreviewSandboxName(2_147_483_647).length <= 63);
});

test("same IDs get distinct identities; preview matching is exact", (t) => {
  const {
    assertWorkspaceIdentity,
    canReusePreviewSandbox,
    getPreviewSandboxName,
    getWorkspaceIdentity,
  } = identity;
  t.mock.property(configModule, "config", {
    ...configModule.config,
    SANDBOX_NAMESPACE: "production",
  });
  const production = getWorkspaceIdentity(1);
  const preview = getPreviewSandboxName(1);
  configModule.config = {
    ...configModule.config,
    SANDBOX_NAMESPACE: "local-test",
  };
  const local = getWorkspaceIdentity(1);
  assert.notEqual(production.sandboxName, local.sandboxName);
  assert.notEqual(production.harnessSessionId, local.harnessSessionId);
  assert.equal(canReusePreviewSandbox(preview, 1), false);
  assert.equal(
    canReusePreviewSandbox("local-test-exercise-preview-11-1234abcd", 1),
    false
  );
  assert.equal(
    canReusePreviewSandbox("local-test-exercise-preview-1-1234abcd-extra", 1),
    false
  );
  assert.equal(canReusePreviewSandbox("exercise-preview-1-1234abcd", 1), false);
  assert.equal(
    canReusePreviewSandbox("local-test-exercise-preview-1-1234abcd", 1),
    true
  );
  assert.throws(
    () =>
      assertWorkspaceIdentity(
        { harnessSessionId: "exercise-1", sandboxName: null },
        1
      ),
    WRONG_WORKSPACE
  );
  assert.throws(
    () =>
      assertWorkspaceIdentity(
        {
          harnessSessionId: local.harnessSessionId,
          sandboxName: production.sandboxName,
        },
        1
      ),
    WRONG_WORKSPACE
  );
});
