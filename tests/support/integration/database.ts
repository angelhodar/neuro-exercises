import { readdir, readFile } from "node:fs/promises";
import { createRequire, Module } from "node:module";
import { after, before, mock } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/lib/db/schema";

const require = createRequire(`${process.cwd()}/package.json`);

// Each node:test file has its own process. Call before importing app code.
export function setupDatabase(seedBefore?: { migration: string; sql: string }) {
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/isolated";
  const postgres = new PGlite();
  const database = drizzle(postgres, { schema });
  // Install synchronously, before other hooks can import server modules.
  const path = require.resolve("./lib/db/index.ts");
  if (require.cache[path]) {
    throw new Error("Install the isolated database before importing app code");
  }
  require.cache[path] = Object.assign(new Module(path), {
    exports: { db: database },
    loaded: true,
  });
  async function migrate() {
    const files = (await readdir("drizzle"))
      .filter((name) => name.endsWith(".sql"))
      .toSorted();
    const migrations = await Promise.all(
      files.map((name) =>
        // PGlite lacks pgvector. Drizzle still names the nullable column
        // when inserting images without embeddings. No similarity search here.
        name === "0003_quiet_goblin_queen.sql"
          ? Promise.resolve("ALTER TABLE medias ADD COLUMN embedding text;")
          : readFile(`drizzle/${name}`, "utf-8")
      )
    );
    if (seedBefore) {
      const index = files.indexOf(seedBefore.migration);
      if (index === -1) {
        throw new Error(`Unknown migration: ${seedBefore.migration}`);
      }
      migrations.splice(index, 0, seedBefore.sql);
    }
    await postgres.exec(migrations.join("\n"));
  }
  // Node can start other before hooks while the migration is in flight.
  const ready = migrate();
  before(() => ready);
  after(async () => {
    Reflect.deleteProperty(require.cache, path);
    mock.restoreAll();
    await postgres.close();
  });
  return { database, postgres, ready };
}
