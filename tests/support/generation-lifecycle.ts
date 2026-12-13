import type { TestContext } from "node:test";
import type { HarnessAgentResumeSessionState } from "@ai-sdk/harness/agent";
import type { Sandbox } from "@vercel/sandbox";
import type { UIMessage } from "ai";
import { createGenerationLifecycle } from "@/lib/ai/agents/implementator/generation-lifecycle";

export const sandbox = {} as Sandbox;
const responseMessage: UIMessage = {
  id: "response",
  parts: [
    { text: "Internal commentary", type: "text" },
    { text: "Final summary", type: "text" },
  ],
  role: "assistant",
};
export const completed = {
  isAborted: false,
  outcome: { status: "completed" },
  responseMessage,
};
export const resumeState: HarnessAgentResumeSessionState = {
  data: { session: "local" },
  harnessId: "test",
  specificationVersion: "harness-v1",
  type: "resume-session",
};

export function fixture(
  t: TestContext,
  options: {
    checkpointError?: boolean;
    sharedClock?: boolean;
    detachError?: boolean;
    destroyError?: boolean;
    releaseError?: boolean;
    refreshLock?: () => Promise<{ id: number } | null>;
    requestSignal?: AbortSignal;
  } = {}
) {
  if (!options.sharedClock) {
    t.mock.timers.enable({ apis: ["setInterval"] });
  }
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
