import { createRequire, registerHooks } from "node:module";
import { after, before, beforeEach, mock } from "node:test";
import type { TestContext } from "node:test";

const require = createRequire(`${process.cwd()}/package.json`);

export function setupServer() {
  // Use the server-only marker's empty server export outside Next's bundler.
  const serverOnlyHook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "server-only") {
        return nextResolve(specifier, {
          ...context,
          conditions: [...context.conditions, "react-server"],
        });
      }
      return nextResolve(specifier, context);
    },
  });

  let requestHeaders = new Headers();

  let deferredAfter: (() => unknown)[] | undefined;

  function setRequestCookie(cookie = "") {
    requestHeaders = new Headers({ cookie });
  }

  function deferAfter(t: TestContext) {
    const callbacks: (() => unknown)[] = [];
    deferredAfter = callbacks;
    t.after(() => {
      deferredAfter = undefined;
    });
    return callbacks;
  }
  before(() => {
    const nextHeaders =
      require("next/headers") as typeof import("next/headers");
    const nextCache = require("next/cache") as typeof import("next/cache");
    const nextServer = require("next/server") as typeof import("next/server");
    mock.method(nextHeaders, "headers", () => Promise.resolve(requestHeaders));
    mock.method(nextCache, "revalidatePath", () => {
      // There is no Next.js route cache in the Node test process.
    });
    mock.method(
      nextServer,
      "after",
      (task: Parameters<typeof nextServer.after>[0]) => {
        if (typeof task === "function") {
          if (deferredAfter) {
            deferredAfter.push(task);
            return;
          }
          // These handlers are called outside Next's server; let their drains complete.
          queueMicrotask(() => {
            void task();
          });
        }
      }
    );
  });
  beforeEach(() => setRequestCookie());
  after(() => {
    serverOnlyHook.deregister();
    mock.restoreAll();
  });
  return { setRequestCookie, deferAfter, getHeaders: () => requestHeaders };
}
