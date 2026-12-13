import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { HarnessAgentResumeSessionState } from "@ai-sdk/harness/agent";
import type { Sandbox } from "@vercel/sandbox";
import type { UIMessage } from "ai";
import { createGenerationLifecycle } from "@/lib/ai/agents/implementator/generation-lifecycle";

const sandbox = {} as Sandbox;
const responseMessage: UIMessage = {
  id: "response",
  parts: [
    { text: "Internal commentary", type: "text" },
    { text: "Final summary", type: "text" },
  ],
  role: "assistant",
};
const completed = {
  isAborted: false,
  outcome: { status: "completed" },
  responseMessage,
};
const resumeState: HarnessAgentResumeSessionState = {
  data: { session: "local" },
  harnessId: "test",
  specificationVersion: "harness-v1",
  type: "resume-session",
};

function fixture(
  t: TestContext,
  options: {
    checkpointError?: boolean;
    detachError?: boolean;
    destroyError?: boolean;
    releaseError?: boolean;
    refreshLock?: () => Promise<{ id: number } | null>;
    requestSignal?: AbortSignal;
  } = {}
) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const calls: { method: string; args: unknown[] }[] = [];
  const lifecycle = createGenerationLifecycle(
    {
      exerciseId: 1,
      generationId: 2,
      requestSignal: options.requestSignal,
      slug: "test",
    },
    {
      createCheckpoint: (...args) => {
        calls.push({ args, method: "checkpoint" });
        if (options.checkpointError) {
          return Promise.reject(new Error("Checkpoint failed"));
        }
        return Promise.resolve("generations/test.zip");
      },
      refreshLock: (...args) => {
        calls.push({ args, method: "heartbeat" });
        return options.refreshLock?.() ?? Promise.resolve({ id: 1 });
      },
      releaseWorkspace: (...args) => {
        calls.push({ args, method: "release" });
        return Promise.resolve(
          options.releaseError && args[2].status === "COMPLETED"
            ? null
            : { id: 1 }
        );
      },
    }
  );
  const session = {
    destroy: () => {
      calls.push({ args: [], method: "destroy" });
      if (options.destroyError) {
        return Promise.reject(new Error("Destroy failed"));
      }
      return Promise.resolve();
    },
    detach: () => {
      calls.push({ args: [], method: "detach" });
      if (options.detachError) {
        return Promise.reject(new Error("Detach failed"));
      }
      return Promise.resolve(resumeState);
    },
  };
  return { calls, lifecycle, session };
}

test("completion checkpoints, detaches, saves final summary, releases lock, then stops heartbeat", async (t) => {
  const { calls, lifecycle, session } = fixture(t);
  lifecycle.attachSession(session);
  t.mock.timers.tick(60_000);
  assert.deepEqual(calls, [{ args: [1, 2], method: "heartbeat" }]);
  calls.length = 0;
  await lifecycle.onEnd(sandbox, completed);
  assert.deepEqual(calls, [
    { args: [sandbox, "test", lifecycle.signal], method: "checkpoint" },
    { args: [], method: "detach" },
    {
      args: [
        1,
        2,
        {
          codeBlobKey: "generations/test.zip",
          harnessResumeState: resumeState,
          status: "COMPLETED",
          summary: "Final summary",
        },
      ],
      method: "release",
    },
  ]);
  t.mock.timers.tick(120_000);
  assert.equal(calls.length, 3);
});

test("losing the lease aborts work and prevents a late completion from saving or releasing", async (t) => {
  const { calls, lifecycle, session } = fixture(t, {
    refreshLock: () => Promise.resolve(null),
  });
  lifecycle.attachSession(session);
  t.mock.timers.tick(60_000);
  await Promise.resolve();
  assert.equal(lifecycle.signal.aborted, true);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    code: "exercise.GENERATION_FAILED",
  });
  t.mock.timers.tick(120_000);
  assert.deepEqual(
    calls.map(({ method }) => method),
    ["heartbeat", "destroy"]
  );
});

test("a temporary refresh failure keeps the agent running and retries the heartbeat", async (t) => {
  const refreshLock = t.mock.fn(() => Promise.resolve({ id: 1 }));
  refreshLock.mock.mockImplementationOnce(() =>
    Promise.reject(new Error("Transient database failure"))
  );
  const { lifecycle, session } = fixture(t, { refreshLock });
  lifecycle.attachSession(session);
  t.mock.timers.tick(60_000);
  await Promise.resolve();
  t.mock.timers.tick(60_000);
  await Promise.resolve();
  assert.equal(refreshLock.mock.callCount(), 2);
  assert.equal(lifecycle.signal.aborted, false);
  await lifecycle.onEnd(sandbox, completed);
});

test("a heartbeat returning after successful release cannot abort the finished session", async (t) => {
  const refresh = Promise.withResolvers<null>();
  const { lifecycle, session } = fixture(t, {
    refreshLock: () => refresh.promise,
  });
  lifecycle.attachSession(session);
  t.mock.timers.tick(60_000);
  await lifecycle.onEnd(sandbox, completed);
  refresh.resolve(null);
  await Promise.resolve();
  assert.equal(lifecycle.signal.aborted, false);
});

test("aborted turns discard the session without creating a checkpoint", async (t) => {
  const request = new AbortController();
  const { calls, lifecycle, session } = fixture(t, {
    requestSignal: request.signal,
  });
  lifecycle.attachSession(session);
  request.abort();
  assert.equal(lifecycle.signal.aborted, true);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    code: "exercise.GENERATION_CANCELLED",
  });
  assert.deepEqual(calls, [
    { args: [], method: "destroy" },
    {
      args: [
        1,
        2,
        {
          lastError: "exercise.GENERATION_CANCELLED",
          status: "ERROR",
        },
      ],
      method: "release",
    },
  ]);
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 2);
});

test("incomplete streams release the lease even if session cleanup fails", async (t) => {
  const { calls, lifecycle, session } = fixture(t, { destroyError: true });
  lifecycle.attachSession(session);
  await assert.rejects(
    lifecycle.onEnd(sandbox, { ...completed, outcome: { status: "failed" } }),
    { code: "exercise.GENERATION_FAILED" }
  );
  assert.deepEqual(
    calls.map((call) => call.method),
    ["destroy", "release"]
  );
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 2);
});

test("checkpoint failures discard the session instead of publishing", async (t) => {
  const { calls, lifecycle, session } = fixture(t, { checkpointError: true });
  lifecycle.attachSession(session);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    message: "Checkpoint failed",
  });
  assert.deepEqual(
    calls.map((call) => call.method),
    ["checkpoint", "destroy", "release"]
  );
  assert.deepEqual(calls.at(-1)?.args, [
    1,
    2,
    {
      lastError: "exercise.GENERATION_FAILED",
      status: "ERROR",
    },
  ]);
});

test("failed detach still marks the generation failed and releases its lock", async (t) => {
  const { calls, lifecycle, session } = fixture(t, { detachError: true });
  lifecycle.attachSession(session);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    message: "Detach failed",
  });
  assert.deepEqual(
    calls.map((call) => call.method),
    ["checkpoint", "detach", "release"]
  );
  assert.deepEqual(calls.at(-1)?.args, [
    1,
    2,
    { lastError: "exercise.GENERATION_FAILED", status: "ERROR" },
  ]);
});

test("failed completion release follows the existing failure path", async (t) => {
  const { calls, lifecycle, session } = fixture(t, { releaseError: true });
  lifecycle.attachSession(session);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    code: "exercise.GENERATION_FAILED",
  });
  assert.deepEqual(
    calls.map((call) => call.method),
    ["checkpoint", "detach", "release", "release"]
  );
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 4);
});

test("setup failures destroy only active sessions before recording the error", async (t) => {
  const { calls, lifecycle, session } = fixture(t);
  lifecycle.attachSession(session);
  await lifecycle.fail();
  assert.deepEqual(calls, [
    { args: [], method: "destroy" },
    {
      args: [
        1,
        2,
        { lastError: "exercise.GENERATION_FAILED", status: "ERROR" },
      ],
      method: "release",
    },
  ]);
  assert.equal(calls.length, 2);
});

test("missing sessions cannot complete a generation", async (t) => {
  const { calls, lifecycle } = fixture(t);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    code: "exercise.GENERATION_FAILED",
  });
  assert.deepEqual(
    calls.map((call) => call.method),
    ["checkpoint", "release"]
  );
});

test("concurrent lifecycle instances do not share active sessions", async (t) => {
  const { calls, lifecycle, session } = fixture(t);
  lifecycle.attachSession(session);
  const otherCalls: string[] = [];
  const other = createGenerationLifecycle(
    { exerciseId: 3, generationId: 4, slug: "other" },
    {
      createCheckpoint: () => Promise.resolve("other.zip"),
      refreshLock: () => Promise.resolve({ id: 2 }),
      releaseWorkspace: () => {
        otherCalls.push("release");
        return Promise.resolve({});
      },
    }
  );
  other.attachSession({
    destroy: () => {
      otherCalls.push("destroy");
      return Promise.resolve();
    },
    detach: () => {
      otherCalls.push("detach");
      return Promise.resolve(resumeState);
    },
  });
  await other.fail();
  assert.deepEqual(otherCalls, ["destroy", "release"]);
  assert.equal(calls.length, 0);
  await lifecycle.onEnd(sandbox, completed);
  assert.equal(calls[1].method, "detach");
});
