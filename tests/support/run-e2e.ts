import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { appUrl, previewUrl } from "./environment";
import { previewBaseUrl } from "./preview-environment";

const exec = promisify(execFile);
const project = `neurogranada-e2e-${process.pid}`;
const password = randomBytes(24).toString("hex");
const env = {
  ...process.env,
  AI_GATEWAY_API_KEY: "",
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  BETTER_AUTH_URL: appUrl,
  BLOB_READ_WRITE_TOKEN: "",
  CARTESIA_API_KEY: "",
  DATABASE_DRIVER: "postgres",
  E2E_DATABASE_PASSWORD: password,
  E2E_TOKEN: randomBytes(32).toString("hex"),
  NEUROGRANADA_E2E: "1",
  NEXT_PUBLIC_BLOB_URL: previewUrl,
  NEXT_TELEMETRY_DISABLED: "1",
  SANDBOX_EXERCISE: "",
  SANDBOX_EXERCISE_BASE64: "",
  SANDBOX_NAMESPACE: `e2e-${process.pid}`,
  SANDBOX_PREVIEW: "",
  SERPER_API_KEY: "",
  VERCEL_AUTOMATION_BYPASS_SECRET: "",
  VERCEL_ENV: "development",
  VERCEL_OIDC_TOKEN: "",
  VERCEL_TOKEN: "",
};
const composeArgs = [
  "compose",
  "-f",
  "tests/support/compose.yml",
  "-p",
  project,
];
const preview = createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(
    "<!doctype html><html lang='es'><body><h1>Vista previa de prueba</h1></body></html>"
  );
});

async function runPlaywright(environment: NodeJS.ProcessEnv) {
  const child = spawn(
    process.execPath,
    ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)],
    { env: environment, stdio: "inherit" }
  );
  const interrupt = () => child.kill("SIGINT");
  const terminate = () => child.kill("SIGTERM");
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", terminate);
  try {
    const exit = Promise.withResolvers<number>();
    child.once("error", exit.reject);
    child.once("exit", (code) => exit.resolve(code ?? 1));
    return await exit.promise;
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", terminate);
  }
}

async function main() {
  if (previewBaseUrl()) {
    process.exitCode = await runPlaywright(process.env);
    return;
  }
  try {
    await exec("docker", [...composeArgs, "up", "-d", "--wait"], { env });
    const { stdout } = await exec(
      "docker",
      [...composeArgs, "port", "postgres", "5432"],
      { env }
    );
    Object.assign(env, {
      DATABASE_URL: `postgresql://e2e:${password}@${stdout.trim()}/neurogranada_e2e`,
    });
    // Import only after the isolated connection is installed; never load developer .env.
    Object.assign(process.env, env);
    const { migrateTestDatabase } = await import("./database");
    await migrateTestDatabase();
    const listening = Promise.withResolvers<undefined>();
    preview.once("error", listening.reject);
    preview.listen(3101, "127.0.0.1", () => listening.resolve(undefined));
    await listening.promise;
    await using logDirectory = await mkdtempDisposable(
      path.join(tmpdir(), "neurogranada-e2e-")
    );
    const serverLog = path.join(logDirectory.path, "next.log");
    await writeFile(serverLog, "", { mode: 0o600 });
    process.exitCode = await runPlaywright({
      ...env,
      E2E_WEB_SERVER_LOG: serverLog,
    });
    if (process.exitCode !== 0) {
      const output = await readFile(serverLog, "utf-8");
      if (output) {
        console.error(`\nNext.js server output:\n${output}`);
      }
    }
  } finally {
    preview.close();
    await exec("docker", [...composeArgs, "down", "--volumes"], { env });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
