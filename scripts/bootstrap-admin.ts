import { Pool } from "pg";
import {
  bootstrapAdmin,
  bootstrapAdminSchema,
} from "../lib/auth/bootstrap-admin";
import { config } from "../lib/config";

async function main() {
  const connectionString = config.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required");
  }
  const target = new URL(connectionString);
  console.log(
    `Bootstrap target: ${target.hostname}:${target.port || "5432"}${target.pathname}`
  );
  if (!process.argv.includes("--confirm")) {
    throw new Error(
      "Verify DATABASE_URL, then rerun with --confirm to provision the first admin"
    );
  }
  const input = bootstrapAdminSchema.safeParse({
    email: config.BOOTSTRAP_ADMIN_EMAIL,
    name: config.BOOTSTRAP_ADMIN_NAME,
    password: config.BOOTSTRAP_ADMIN_PASSWORD,
  });
  if (!input.success) {
    throw new Error(
      "Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD (12–128 characters)"
    );
  }

  const pool = new Pool({ connectionString });
  try {
    const client = await pool.connect();
    try {
      const result = await bootstrapAdmin(client, input.data);
      console.log(
        result.created
          ? "Initial administrator created"
          : "Administrator already exists; no changes made"
      );
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Admin bootstrap failed"
  );
  process.exitCode = 1;
});
