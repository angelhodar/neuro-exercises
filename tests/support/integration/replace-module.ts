import { createRequire, Module } from "node:module";
import type { TestContext } from "node:test";

const require = createRequire(`${process.cwd()}/package.json`);

// tsx loads server modules through CommonJS. Install before importing the
// consumer, in a dedicated test file so its cached imports cannot leak.
export function replaceModule(t: TestContext, source: string, exports: object) {
  const path = require.resolve(source);
  if (require.cache[path]) {
    throw new Error(`Already imported ${source}`);
  }
  require.cache[path] = Object.assign(new Module(path), {
    exports,
    loaded: true,
  });
  t.after(() => {
    Reflect.deleteProperty(require.cache, path);
  });
}
