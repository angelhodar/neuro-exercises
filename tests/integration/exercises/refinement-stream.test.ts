import assert from "node:assert/strict";
import { test } from "node:test";

import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { WideEvent } from "evlog";
import {
  enableDiagnosticsChannel,
  subscribeToWideEvents,
} from "evlog/diagnostics";
import type { RefinementAction } from "@/lib/schemas/exercise-refinement";
import { setupAuth } from "@/tests/support/integration/auth";
import { question, proposal } from "@/tests/support/refinement";

const authFixture = setupAuth();

test("a text-only response leaves a retry point and the next answer uses the persisted question", async (t) => {
  const { ownerId, ownerCookie } = authFixture();
  const { POST } = await import("@/app/api/exercise-refinement/route");
  const { createRequirementDraftFromIdea, findRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  const { id } = await createRequirementDraftFromIdea(ownerId, "Original idea");
  const turns: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (...[input, init]: Parameters<typeof fetch>) => {
      turns.push(await new Request(input, init).text());
      const part = turns.length === 2 ? question : proposal;
      const chunks: LanguageModelV4StreamPart[] =
        turns.length === 1
          ? [
              { id: "text", type: "text-start" },
              { id: "text", type: "text-delta", delta: "No tool" },
              { id: "text", type: "text-end" },
            ]
          : [
              {
                type: "tool-call",
                toolName: part.type.slice(5),
                toolCallId: part.toolCallId,
                input: JSON.stringify(part.input),
              },
            ];
      chunks.push({
        type: "finish",
        finishReason: {
          unified: turns.length === 1 ? "stop" : "tool-calls",
          raw: undefined,
        },
        usage: {
          inputTokens: {
            total: 3,
            cacheRead: undefined,
            cacheWrite: undefined,
            noCache: 3,
          },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
      });
      return new Response(
        chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
        { headers: { "content-type": "text/event-stream" } }
      );
    }
  );
  const first = await POST(refinementRequest(id, ownerCookie));
  assert.equal(first.headers.get("x-draft-revision"), "1");
  assert.match(await first.text(), /exercise\.REFINEMENT_FAILED/u);
  assert.equal((await findRequirementDraft(id, ownerId))?.messages.length, 1);
  const second = await POST(refinementRequest(id, ownerCookie, 1));
  assert.match(await second.text(), /"type":"data-draft-revision","data":3/u);
  assert.equal((await POST(refinementRequest(id, ownerCookie, 2))).status, 409);
  const answered = await POST(
    refinementRequest(id, ownerCookie, 3, {
      type: "answer",
      toolCallId: question.toolCallId,
      answer: { freeText: "Ten trials", selected: [] },
    })
  );
  assert.match(await answered.text(), /"type":"data-draft-revision","data":5/u);
  assert.equal(turns.length, 3);
  assert.match(turns[2], /Original idea/u);
  assert.match(turns[2], /Ten trials/u);
  assert.doesNotMatch(turns[2], /No tool/u);
  const saved = await findRequirementDraft(id, ownerId);
  assert.equal(saved?.revision, 5);
  assert.equal(saved?.messages.at(-1)?.parts.at(-1)?.type, proposal.type);
});

function refinementRequest(
  draftId: string,
  cookie: string,
  revision = 0,
  action?: RefinementAction
) {
  return new Request(
    "http://localhost:3000/api/exercise-refinement?private=query-secret",
    {
      body: JSON.stringify({
        draftId,
        action: action ?? { type: "continue" },
        revision,
      }),
      headers: { cookie, "x-request-id": "untrusted-client-id" },
      method: "POST",
    }
  );
}

test(
  "refinement keeps concurrent stream outcomes and AI metadata on their own request",
  { timeout: 5000 },
  async (t) => {
    const { setRequestCookie, ownerCookie, memberCookie, ownerId, memberId } =
      authFixture();

    const { createRequirementDraft } = await import("@/app/actions/exercises");
    const { POST } = await import("@/app/api/exercise-refinement/route");
    const { config } = await import("@/lib/config");
    const { findRequirementDraft } =
      await import("@/lib/exercises/requirement-drafts");

    setRequestCookie(ownerCookie);
    const first = await createRequirementDraft("Complete this turn");
    setRequestCookie(memberCookie);
    const second = await createRequirementDraft("Fail this turn");
    assert.ok(first.ok && second.ok);

    const gatewayFetch = t.mock.method(
      globalThis,
      "fetch",
      async (...[input, init]: Parameters<typeof fetch>) => {
        const request = new Request(input, init);
        assert.equal(
          request.url,
          "https://ai-gateway.vercel.sh/v4/ai/language-model"
        );
        assert.equal(
          request.headers.get("ai-language-model-id"),
          config.AI_REQUIREMENTS_MODEL
        );
        const chunks: LanguageModelV4StreamPart[] = (
          await request.text()
        ).includes("Fail this turn")
          ? [
              {
                error: "synthetic provider body that must stay private",
                type: "error",
              },
            ]
          : [
              { id: "answer", type: "text-start" },
              { delta: "Synthetic answer", id: "answer", type: "text-delta" },
              { id: "answer", type: "text-end" },
              {
                type: "tool-call",
                toolName: "askUserQuestion",
                toolCallId: question.toolCallId,
                input: JSON.stringify(question.input),
              },
              {
                finishReason: { raw: undefined, unified: "stop" },
                type: "finish",
                usage: {
                  inputTokens: {
                    cacheRead: undefined,
                    cacheWrite: undefined,
                    noCache: 3,
                    total: 3,
                  },
                  outputTokens: { reasoning: undefined, text: 10, total: 10 },
                },
              },
            ];
        return new Response(
          chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
          {
            headers: { "content-type": "text/event-stream" },
          }
        );
      }
    );

    t.after(await enableDiagnosticsChannel());
    const events: WideEvent[] = [];
    const errorOutput: unknown[][] = [];
    t.mock.method(console, "error", (...args: unknown[]) => {
      errorOutput.push(args);
    });
    const finished = Promise.withResolvers<undefined>();
    t.after(
      await subscribeToWideEvents((event) => {
        if (event.operation === "exercise.refine") {
          events.push(event);
          if (events.length === 2) {
            finished.resolve(undefined);
          }
        }
      })
    );
    const [success, failure] = await Promise.all([
      POST(refinementRequest(first.data.id, ownerCookie)),
      POST(refinementRequest(second.data.id, memberCookie)),
    ]);
    assert.equal(success.status, 200);
    assert.equal(failure.status, 200);
    assert.equal(failure.headers.get("x-draft-revision"), "1");
    const [answer, error] = await Promise.all([success.text(), failure.text()]);
    assert.match(answer, /Synthetic answer/u);
    assert.match(answer, /"type":"data-draft-revision","data":2/u);
    assert.equal(gatewayFetch.mock.callCount(), 2);
    assert.match(error, /exercise\.REFINEMENT_FAILED/u);
    assert.doesNotMatch(error, /synthetic provider body/u);
    await finished.promise;

    const completed = events.find((event) => event.userId === ownerId);
    const failed = events.find((event) => event.userId === memberId);
    assert.ok(completed && failed);
    assert.equal(events.length, 2);
    assert.equal(completed.outcome, "completed");
    assert.equal(failed.outcome, "failed");
    assert.equal(failed.errorCode, "exercise.REFINEMENT_FAILED");
    assert.equal(failed.status, 200);
    assert.notEqual(completed.requestId, failed.requestId);
    assert.match(JSON.stringify(completed.ai), /"totalTokens":13/u);
    assert.doesNotMatch(
      JSON.stringify(events),
      /synthetic provider body|Complete this turn|Fail this turn|Synthetic answer|untrusted-client-id|query-secret/u
    );
    assert.doesNotMatch(
      errorOutput.flat().map(String).join("\n"),
      /synthetic provider body/u
    );
    assert.equal(
      (await findRequirementDraft(first.data.id, ownerId))?.messages.length,
      2
    );
    assert.equal(
      (await findRequirementDraft(second.data.id, memberId))?.messages.length,
      1
    );
  }
);
