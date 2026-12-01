import { defineConfig } from "drizzle-kit";
import { config } from "./lib/config";

export default defineConfig({
  dbCredentials: {
    url: config.DATABASE_URL ?? "",
  },
  dialect: "postgresql",
  out: "./drizzle",
  schema: "./lib/db/schema.ts",
});
