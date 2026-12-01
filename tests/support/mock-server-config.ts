import { createRequire } from "node:module";
import { mock } from "node:test";

const require = createRequire(`${process.cwd()}/package.json`);

// Install before importing application code that consumes the config.
export async function mockServerConfig() {
  const original = await import("../../lib/config");
  const configModule = require.cache[require.resolve("./lib/config.ts")];
  if (!configModule) {
    throw new Error("Server config module was not loaded");
  }
  const fixture = { ...original };
  mock.property(configModule, "exports", fixture);
  return fixture;
}
