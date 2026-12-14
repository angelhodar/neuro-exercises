import path from "node:path";
import { loadEnvFile } from "node:process";
import { z } from "zod";

const postgresProtocol = /^postgres(?:ql)?$/;
const emptyAsUndefined = (value: unknown) => (value === "" ? undefined : value);

const configSchema = z
  .object({
    AGENT_BROWSER_SNAPSHOT_ID: z.string().optional(),
    AI_GATEWAY_API_KEY: z.string().optional(),
    AI_IMAGE_MODEL: z.string().default("spacexai/grok-imagine-image-2.0"),
    AI_IMPLEMENTATION_MODEL: z.string().default("google/gemini-4-neon"),
    AI_METADATA_MODEL: z.string().default("google/gemini-4-neon"),
    AI_REQUIREMENTS_MODEL: z.string().default("anthropic/claude-haiku-5.5"),
    AI_REVIEW_MODEL: z.string().default("google/gemini-4-neon"),
    AI_SPEECH_MODEL: z.string().default("assemblyai/tts-1"),
    BETTER_AUTH_BASE_URL: z.string().optional(),
    BETTER_AUTH_URL: z.string().optional(),
    BLOB_STORE_ID: z.string().trim().optional(),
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
    E2E_TOKEN: z.string().optional(),
    PRIVATE_BLOB_STORE_ID: z.string().optional(),
    REPO_URL: z
      .url({ protocol: /^https$/ })
      .default("https://github.com/angelhodar/neuro-exercises.git"),
    SANDBOX_BRANCH: z.string().optional(),
    SANDBOX_NAME: z.string().optional(),
    SANDBOX_NAMESPACE: z.string().optional(),
    SANDBOX_PROJECT_DIR: z
      .string()
      .trim()
      .startsWith("/")
      .transform((directory) => path.posix.resolve(directory))
      .refine((directory) => directory !== "/", "Expected a project directory")
      .default("/vercel/neuro-exercises"),
    SERPER_API_KEY: z.string().optional(),
    VERCEL: z.string().optional(),
    VERCEL_BRANCH_URL: z.preprocess(emptyAsUndefined, z.hostname().optional()),
    VERCEL_ENV: z.string().optional(),
    VERCEL_GIT_COMMIT_REF: z.string().optional(),
    VERCEL_GIT_COMMIT_SHA: z.string().optional(),
    VERCEL_PROJECT_ID: z.string().optional(),
    VERCEL_URL: z.preprocess(emptyAsUndefined, z.hostname().optional()),
  })
  .transform((env) => ({
    ...env,
    DATABASE_DRIVER:
      env.DATABASE_DRIVER ??
      (URL.parse(env.DATABASE_URL ?? "")?.hostname.endsWith(".neon.tech")
        ? "neon"
        : "postgres"),
  }))
  .readonly();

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

export const config = configSchema.parse(process.env);
