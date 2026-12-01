import path from "node:path";
import { loadEnvFile } from "node:process";
import { z } from "zod";

const postgresProtocol = /^postgres(?:ql)?$/;
const emptyAsUndefined = (value: unknown) => (value === "" ? undefined : value);

const configSchema = z
  .object({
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
    VERCEL: z.string().optional(),
    VERCEL_GIT_COMMIT_REF: z.string().optional(),
    VERCEL_GIT_COMMIT_SHA: z.string().optional(),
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
