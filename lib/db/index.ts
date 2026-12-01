import { drizzle as neonDrizzle } from "drizzle-orm/neon-http";
import { drizzle as postgresDrizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { config } from "../config";
import * as schema from "./schema";

const connectionString = config.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

const globalDatabase = globalThis as typeof globalThis & {
  postgresPool?: Pool;
};

function getPostgresPool() {
  const pool = globalDatabase.postgresPool ?? new Pool({ connectionString });
  if (process.env.NODE_ENV !== "production") {
    globalDatabase.postgresPool = pool;
  }
  return pool;
}

export const db: PgDatabase<PgQueryResultHKT, typeof schema> =
  config.DATABASE_DRIVER === "neon"
    ? neonDrizzle(connectionString, { schema })
    : postgresDrizzle(getPostgresPool(), { schema });
