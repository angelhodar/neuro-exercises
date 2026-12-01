import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { DrizzleQueryError, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { config } from "../lib/config";
import { accounts, users } from "../lib/db/schema";

async function main() {
  const parsed = z
    .object({
      email: z.email().trim().toLowerCase(),
      name: z.string().trim().min(1).max(255),
      password: z.string().min(12).max(128),
    })
    .safeParse({
      email: config.BOOTSTRAP_ADMIN_EMAIL,
      name: config.BOOTSTRAP_ADMIN_NAME,
      password: config.BOOTSTRAP_ADMIN_PASSWORD,
    });

  if (!parsed.success) {
    throw new Error(
      "Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD (12-128 characters)"
    );
  }

  const { email, name, password } = parsed.data;
  const { db } = await import("../lib/db");

  try {
    const created = await db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select({ role: users.role })
          .from(users)
          .where(eq(sql`lower(${users.email})`, email))
          .limit(1);
        if (existing) {
          if (!existing.role?.split(",").includes("admin")) {
            throw new Error(
              "Email already exists; refusing to change its role or password"
            );
          }
          return false;
        }

        const [admin] = await tx
          .select({ id: users.id })
          .from(users)
          .where(sql`'admin' = ANY(string_to_array(${users.role}, ','))`)
          .limit(1);
        if (admin) {
          throw new Error(
            "An administrator already exists; use the admin dashboard to create users"
          );
        }

        const id = randomUUID();
        await tx.insert(users).values({ email, id, name, role: "admin" });
        await tx.insert(accounts).values({
          accountId: id,
          id: randomUUID(),
          password: await hashPassword(password),
          providerId: "credential",
          userId: id,
        });
        return true;
      },
      { isolationLevel: "serializable" }
    );
    console.log(
      created
        ? "Initial administrator created"
        : "Administrator already exists; no changes made"
    );
  } finally {
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  // Drizzle query errors include parameters such as password hashes.
  console.error(
    error instanceof Error && !(error instanceof DrizzleQueryError)
      ? error.message
      : "Admin bootstrap failed"
  );
  process.exitCode = 1;
});
