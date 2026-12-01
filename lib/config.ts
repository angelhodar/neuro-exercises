import path from "node:path";
import { loadEnvFile } from "node:process";
import { z } from "zod";

const postgresProtocol = /^postgres(?:ql)?$/;
const emptyAsUndefined = (value: unknown) => (value === "" ? undefined : value);

const configSchema = z
  .object({
    AGENT_BROWSER_SNAPSHOT_ID: z.string().optional(),
    AI_GATEWAY_API_KEY: z.string().optional(),
    BETTER_AUTH_BASE_URL: z.string().optional(),
    BETTER_AUTH_URL: z.string().optional(),
    BOOTSTRAP_ADMIN_EMAIL: z.string().optional(),
    BOOTSTRAP_ADMIN_NAME: z.string().optional(),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().optional(),
    DATABASE_DRIVER: z.preprocess(
      emptyAsUndefined,
      z.enum(["postgres", "neon"]).optional()
    ),
    DATABASE_URL: z.preprocess(
      emptyAsUndefined,
      z.url({ protocol: postgresProtocol }).optional()
    ),
    PRIVATE_STORE_ID: z.string().optional(),
    REPO_URL: z
      .url({ protocol: /^https$/ })
      .default("https://github.com/angelhodar/neuro-exercises.git"),
    SANDBOX_BRANCH: z.string().optional(),
    SANDBOX_NAME: z.string().optional(),
    SANDBOX_PROJECT_DIR: z
      .string()
      .trim()
      .startsWith("/")
      .transform((directory) => path.posix.resolve(directory))
      .refine((directory) => directory !== "/", "Expected a project directory")
      .default("/vercel/neuro-exercises"),
    SERPER_API_KEY: z.string().optional(),
    VERCEL: z.string().optional(),
    VERCEL_GIT_COMMIT_SHA: z.string().optional(),
  })
  .transform((env) => ({
    ...env,
    DATABASE_DRIVER:
      env.DATABASE_DRIVER ??
      (URL.parse(env.DATABASE_URL ?? "")?.hostname.endsWith(".neon.tech")
        ? "neon"
        : "postgres"),
  }));

if (!process.env.VERCEL) {
  try {
    loadEnvFile();
  } catch (error) {
    // A local .env file is optional
    const isMissingEnvFile =
      error instanceof Error && "code" in error && error.code === "ENOENT";

    if (!isMissingEnvFile) {
      throw error;
    }
  }
}

export const config = Object.freeze({
  ...configSchema.parse(process.env),
  // Storage and sandbox checks read their environment when invoked.
  get BLOB_STORE_ID() {
    return process.env.BLOB_STORE_ID?.trim();
  },
  get SANDBOX_NAMESPACE() {
    return process.env.SANDBOX_NAMESPACE;
  },
  get VERCEL_ENV() {
    return process.env.VERCEL_ENV;
  },
  get VERCEL_GIT_COMMIT_REF() {
    return process.env.VERCEL_GIT_COMMIT_REF;
  },
  get VERCEL_PROJECT_ID() {
    return process.env.VERCEL_PROJECT_ID;
  },
});

export function getPreviewFixtureConfig() {
  // The fixture gate must reject missing or malformed runtime values without throwing.
  return {
    hasDatabaseUrl: URL.canParse(process.env.DATABASE_URL ?? ""),
    token: process.env.E2E_TOKEN,
  };
}
