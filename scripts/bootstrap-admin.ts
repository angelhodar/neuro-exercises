import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { config } from "@/lib/config";
import { accounts, users } from "@/lib/db/schema";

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
    console.error(
      "Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, and BOOTSTRAP_ADMIN_PASSWORD (12-128 characters)"
    );
    process.exitCode = 1;
    return;
  }

  const { email, name, password } = parsed.data;
  const { db } = await import("@/lib/db");

  try {
    const result = await db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select({ role: users.role })
          .from(users)
          .where(eq(sql`lower(${users.email})`, email))
          .limit(1);
        if (existing) {
          if (!existing.role?.split(",").includes("admin")) {
            return {
              message:
                "Email already exists; refusing to change its role or password",
              ok: false,
            };
          }
          return {
            message: "Administrator already exists; no changes made",
            ok: true,
          };
        }

        const [admin] = await tx
          .select({ id: users.id })
          .from(users)
          .where(sql`'admin' = ANY(string_to_array(${users.role}, ','))`)
          .limit(1);
        if (admin) {
          return {
            message:
              "An administrator already exists; use the admin dashboard to create users",
            ok: false,
          };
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
        return { message: "Initial administrator created", ok: true };
      },
      { isolationLevel: "serializable" }
    );
    if (!result.ok) {
      console.error(result.message);
      process.exitCode = 1;
      return;
    }
    console.info(result.message);
  } finally {
    await db.$client.end();
  }
}

void main().catch(() => {
  console.error("Could not bootstrap the initial administrator");
  process.exitCode = 1;
});
