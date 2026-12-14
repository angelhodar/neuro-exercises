import assert from "node:assert/strict";
import { test } from "node:test";

import type { WideEvent } from "evlog";
import {
  enableDiagnosticsChannel,
  subscribeToWideEvents,
} from "evlog/diagnostics";
import { setupServer } from "@/tests/support/integration/server";

setupServer();

test("the route boundary keeps logger context across awaits and preserves the stream", async (t) => {
  const { useLogger } = await import("@/lib/logs/evlog");
  const { withAppRoute } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "test.stream") {
        logged.resolve(event);
      }
    })
  );
  const response = new Response("data: example\n\n", {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
    },
  });
  const handler = withAppRoute(
    "test.stream",
    async (_request, { params }: { params: Promise<{ draftId: string }> }) => {
      const { draftId } = await params;
      assert.equal(draftId, "draft-1");
      useLogger().set({ draftId });
      return response;
    }
  );
  const result = await handler(
    new Request(
      "http://localhost:3000/api/drafts/draft-1?private=query-secret"
    ),
    { params: Promise.resolve({ draftId: "draft-1" }) }
  );
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(await result.text(), "data: example\n\n");
  const event = await logged.promise;
  assert.equal(event.path, "/api/drafts/draft-1");
  assert.equal(event.draftId, "draft-1");
});

test("a transport failure keeps the original SSE status in the wide event", async (t) => {
  const { withAppRoute } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "test.transport") {
        logged.resolve(event);
      }
    })
  );
  const stream = new ReadableStream({
    start(controller) {
      controller.error(new Error("private-transport-error"));
    },
  });
  const handler = withAppRoute("test.transport", () =>
    Promise.resolve(
      new Response(stream, { headers: { "content-type": "text/event-stream" } })
    )
  );
  const response = await handler(new Request("http://localhost:3000/api/test"));
  assert.equal(response.status, 200);
  await assert.rejects(response.text(), /private-transport-error/u);

  const event = await logged.promise;
  assert.equal(event.status, 200);
  assert.equal(event.outcome, "failed");
  assert.equal(event.errorCode, "common.INTERNAL_ERROR");
  assert.match(JSON.stringify(event.error), /at .+:\d+:\d+/u);
  assert.doesNotMatch(JSON.stringify(event), /private-transport-error/u);
});

test("API failures log stack frames without the exception message or URL tokens", async (t) => {
  const { withAppRoute } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "test.failure") {
        logged.resolve(event);
      }
    })
  );
  const handler = withAppRoute("test.failure", () =>
    Promise.reject(
      new Error("private-exception\n    at private-message (/secret:1:1)")
    )
  );
  const response = await handler(
    new Request(
      "http://localhost:3000/api/auth/reset-password/private-reset-token?private=query-secret"
    )
  );
  assert.equal(response.status, 500);
  const event = await logged.promise;
  assert.equal(event.path, "/api/auth/reset-password/[token]");
  assert.match(JSON.stringify(event.error), /at .+:\d+:\d+/u);
  assert.doesNotMatch(
    JSON.stringify(event),
    /private-reset-token|query-secret|private-exception|private-message/u
  );
  assert.deepEqual(await response.json(), {
    error: { code: "common.INTERNAL_ERROR", requestId: event.requestId },
  });
});

test("the framework error reporter keeps stack frames and masks share tokens", async (t) => {
  const { reportRequestError } = await import("@/lib/logs/request");
  const logged = Promise.withResolvers<WideEvent>();
  t.after(await enableDiagnosticsChannel());
  t.after(
    await subscribeToWideEvents((event) => {
      if (event.operation === "next.request_error") {
        logged.resolve(event);
      }
    })
  );
  await reportRequestError(
    new Error("private-render-exception"),
    {
      headers: {},
      method: "GET",
      path: "/s/private-share-token?q=private-query",
    },
    {
      revalidateReason: undefined,
      routePath: "/s/[token]",
      routeType: "render",
      routerKind: "App Router",
    }
  );
  const event = await logged.promise;
  assert.equal(event.path, "/s/[token]");
  assert.equal(event.source, "render");
  assert.match(JSON.stringify(event.error), /at .+:\d+:\d+/u);
  assert.doesNotMatch(
    JSON.stringify(event),
    /private-render-exception|private-share-token|private-query/u
  );
});
