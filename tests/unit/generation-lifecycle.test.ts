import assert from "node:assert/strict";
import { test } from "node:test";

import {
  completed,
  fixture,
  resumeState,
  sandbox,
} from "@/tests/support/generation-lifecycle";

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

for (const scenario of [
  {
    name: "checkpoint",
    options: { checkpointError: true },
    message: "Checkpoint failed",
  },
  { name: "detach", options: { detachError: true }, message: "Detach failed" },
]) {
  test(`${scenario.name} failures release the lock without publishing`, async (t) => {
    const { calls, lifecycle, session } = fixture(t, scenario.options);
    lifecycle.attachSession(session);
    await assert.rejects(lifecycle.onEnd(sandbox, completed), {
      message: scenario.message,
    });
    assert.deepEqual(
      calls
        .filter((call) => call.method === "release")
        .map((call) => call.args[2]),
      [{ lastError: "exercise.GENERATION_FAILED", status: "ERROR" }]
    );
    if (scenario.options.checkpointError) {
      assert.ok(calls.some((call) => call.method === "destroy"));
    }
  });
}

test("failed completion release follows the existing failure path", async (t) => {
  const { calls, lifecycle, session } = fixture(t, { releaseError: true });
  lifecycle.attachSession(session);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    code: "exercise.GENERATION_FAILED",
  });
  const releases = calls.filter((call) => call.method === "release");
  assert.equal(releases.length, 2);
  assert.deepEqual(releases.at(-1)?.args[2], {
    lastError: "exercise.GENERATION_FAILED",
    status: "ERROR",
  });
  const count = calls.length;
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, count);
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
});

test("missing sessions cannot complete a generation", async (t) => {
  const { calls, lifecycle } = fixture(t);
  await assert.rejects(lifecycle.onEnd(sandbox, completed), {
    code: "exercise.GENERATION_FAILED",
  });
  assert.deepEqual(calls.at(-1)?.args[2], {
    lastError: "exercise.GENERATION_FAILED",
    status: "ERROR",
  });
});
test("concurrent lifecycle instances do not share active sessions", async (t) => {
  const { calls, lifecycle, session } = fixture(t);
  lifecycle.attachSession(session);
  const other = fixture(t, { sharedClock: true });
  other.lifecycle.attachSession(other.session);
  await other.lifecycle.fail();
  assert.deepEqual(
    other.calls.map((call) => call.method),
    ["destroy", "release"]
  );
  assert.equal(calls.length, 0);
  await lifecycle.onEnd(sandbox, completed);
  assert.ok(calls.some((call) => call.method === "detach"));
});
