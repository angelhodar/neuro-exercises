import { drizzle as neonDrizzle } from "drizzle-orm/neon-serverless";
import { drizzle as postgresDrizzle } from "drizzle-orm/node-postgres";
import { config } from "../config";
import * as schema from "./schema";

const connectionString = config.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required");
}

export const db =
  config.DATABASE_DRIVER === "neon"
    ? neonDrizzle({ connection: connectionString, schema })
    : postgresDrizzle({ connection: connectionString, schema });
