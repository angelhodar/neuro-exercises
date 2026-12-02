import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import type { RequestLogger } from "evlog";
import { z } from "zod";
import { config } from "@/lib/config";
import { accounts, users } from "@/lib/db/schema";
import { runOperatorCommand } from "@/lib/operator-log";

async function main(log: RequestLogger) {
  log.set({ stage: "configuration" });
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
    throw new Error("Bootstrap configuration missing");
  }

  const { email, name, password } = parsed.data;
  const { db } = await import("@/lib/db");
  log.set({ stage: "provision" });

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
            log.set({ reason: "existing_non_admin" });
            console.error(
              "Email already exists; refusing to change its role or password"
            );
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
          log.set({ reason: "initial_admin_exists" });
          console.error(
            "An administrator already exists; use the admin dashboard to create users"
          );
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
    log.set({ outcome: created ? "completed" : "unchanged" });
    console.log(
      created
        ? "Initial administrator created"
        : "Administrator already exists; no changes made"
    );
  } finally {
    await db.$client.end();
  }
}

void runOperatorCommand("account.bootstrap_admin", main);
