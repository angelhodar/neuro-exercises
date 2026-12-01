import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const invalidSettings = /DATABASE_DRIVER/;
const invalidDatabaseUrl = /DATABASE_URL/;
const invalidSandboxSettings = /SANDBOX_PROJECT_DIR/;
const databaseUrl = "postgresql://localhost/from-file";
const configDefaults = {
  AI_IMAGE_MODEL: "spacexai/grok-imagine-image-2.0",
  AI_IMPLEMENTATION_MODEL: "anthropic/claude-sonnet-5.5",
  AI_METADATA_MODEL: "google/gemini-4-neon",
  AI_REQUIREMENTS_MODEL: "anthropic/claude-sonnet-5.5",
  AI_REVIEW_MODEL: "anthropic/claude-sonnet-5.5",
  AI_SPEECH_MODEL: "assemblyai/tts-1",
  REPO_URL: "https://github.com/angelhodar/neuro-exercises.git",
  SANDBOX_PROJECT_DIR: "/vercel/neuro-exercises",
};

function readConfig(
  directory: string,
  env: Record<string, string> = {},
  envAfterImport: Record<string, string> = {}
) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--eval",
      `
        process.chdir(process.argv[1]);
        const { config } = require("./lib/config.ts");
        Object.assign(process.env, JSON.parse(process.argv[2]));
        console.log(JSON.stringify(config));
      `,
      directory,
      JSON.stringify(envAfterImport),
    ],
    { encoding: "utf-8", env: { NODE_ENV: "test", ...env } }
  );
}

test("configuration loads local defaults and skips .env on Vercel", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "neuro-config-"));
  t.after(() => rmSync(directory, { recursive: true }));

  const withoutFile = readConfig(directory);
  assert.equal(withoutFile.status, 0, withoutFile.stderr);
  assert.deepEqual(JSON.parse(withoutFile.stdout), {
    ...configDefaults,
    DATABASE_DRIVER: "postgres",
  });

  writeFileSync(
    path.join(directory, ".env"),
    `DATABASE_URL=${databaseUrl}\nDATABASE_DRIVER=postgres\nSANDBOX_NAME=local\nSERPER_API_KEY=fixture-search-key\n`
  );
  const local = readConfig(directory, { SANDBOX_NAME: "from-process" });
  assert.equal(local.status, 0, local.stderr);
  assert.deepEqual(JSON.parse(local.stdout), {
    ...configDefaults,
    DATABASE_DRIVER: "postgres",
    DATABASE_URL: databaseUrl,
    SANDBOX_NAME: "from-process",
    SERPER_API_KEY: "fixture-search-key",
  });

  const deploymentConfig = {
    AI_IMAGE_MODEL: "fixture/images",
    AI_IMPLEMENTATION_MODEL: "fixture/implementation",
    AI_METADATA_MODEL: "fixture/metadata",
    AI_REQUIREMENTS_MODEL: "fixture/requirements",
    AI_REVIEW_MODEL: "fixture/review",
    AI_SPEECH_MODEL: "fixture/speech",
    BLOB_STORE_ID: "store_fixture",
    E2E_TOKEN: "synthetic-preview-token-at-least-32-characters",
    PRIVATE_BLOB_STORE_ID: "store_private_fixture",
    SANDBOX_NAMESPACE: "preview-test",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "feature/test",
    VERCEL_PROJECT_ID: "prj-test",
  };
  const hosted = readConfig(
    directory,
    { ...deploymentConfig, BLOB_STORE_ID: " store_fixture ", VERCEL: "1" },
    Object.fromEntries(
      Object.keys(deploymentConfig).map((key) => [key, "changed-after-import"])
    )
  );
  assert.equal(hosted.status, 0, hosted.stderr);
  assert.deepEqual(JSON.parse(hosted.stdout), {
    ...configDefaults,
    ...deploymentConfig,
    DATABASE_DRIVER: "postgres",
    VERCEL: "1",
  });

  const invalid = readConfig(directory, { DATABASE_DRIVER: "mysql" });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, invalidSettings);

  const invalidDatabase = readConfig(directory, { DATABASE_URL: "not a URL" });
  assert.equal(invalidDatabase.status, 1);
  assert.match(invalidDatabase.stderr, invalidDatabaseUrl);
});

test("configuration infers the database driver and honors explicit overrides", () => {
  const cases = [
    { databaseUrl, expected: "postgres" },
    {
      databaseUrl: "postgresql://db.example.invalid/dev",
      expected: "postgres",
    },
    { databaseUrl: "postgresql://ep-example.neon.tech/dev", expected: "neon" },
    {
      databaseUrl: "postgresql://ep-example.neon.tech/dev",
      driver: "postgres",
      expected: "postgres",
    },
  ];

  for (const { databaseUrl: url, driver, expected } of cases) {
    const result = readConfig(process.cwd(), {
      DATABASE_DRIVER: driver ?? "",
      DATABASE_URL: url,
      VERCEL: "1",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      ...configDefaults,
      DATABASE_DRIVER: expected,
      DATABASE_URL: url,
      VERCEL: "1",
    });
  }
});

test("configuration accepts a sandbox repository and checkout override", () => {
  const result = readConfig(process.cwd(), {
    REPO_URL: "https://github.com/example/demo.git",
    SANDBOX_PROJECT_DIR: "/vercel/demo/",
    VERCEL: "1",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    ...configDefaults,
    DATABASE_DRIVER: "postgres",
    REPO_URL: "https://github.com/example/demo.git",
    SANDBOX_PROJECT_DIR: "/vercel/demo",
    VERCEL: "1",
  });

  const invalid = readConfig(process.cwd(), {
    SANDBOX_PROJECT_DIR: "demo",
    VERCEL: "1",
  });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, invalidSandboxSettings);
});
