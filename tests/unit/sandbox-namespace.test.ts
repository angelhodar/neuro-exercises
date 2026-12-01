import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import type { TestContext } from "node:test";
import { mockServerConfig } from "../support/mock-server-config";

const DERIVED_NAMESPACE = /^preview-[a-f0-9]{16}$/;
const MISSING_METADATA = /requires VERCEL_PROJECT_ID/;
const INVALID_NAMESPACE = /SANDBOX_NAMESPACE/;

let configModule: Awaited<ReturnType<typeof mockServerConfig>>;
let identity: typeof import("../../lib/sandbox/identity");
let authorizeE2E: typeof import("../../lib/e2e/access").authorizeE2E;

before(async () => {
  configModule = await mockServerConfig();
  identity = await import("../../lib/sandbox/identity");
  ({ authorizeE2E } = await import("../../lib/e2e/access"));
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
  previewConfig(t);
  const token = "synthetic-preview-token-at-least-32-characters";
  t.mock.property(process, "env", {
    ...process.env,
    DATABASE_URL: "postgresql://test:test@localhost/test",
    E2E_TOKEN: token,
  });
  const access = authorizeE2E(
    new Request("https://preview.example/api/e2e/setup", {
      headers: { authorization: `Bearer ${token}` },
    })
  );
  assert.ok(!(access instanceof Response));
  assert.equal(access.namespace, identity.getSandboxNamespace());
});
