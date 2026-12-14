import assert from "node:assert/strict";
import { test } from "node:test";
import type { WideEvent } from "evlog";
import {
  enableDiagnosticsChannel,
  subscribeToWideEvents,
} from "evlog/diagnostics";
import { question, proposal } from "@/lib/e2e/refinement";
import type { RefinementAction } from "@/lib/schemas/exercise-refinement";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

function response(part?: typeof question | typeof proposal) {
  return Response.json({
    content: part
      ? [
          { type: "reasoning", text: "Synthetic summary" },
          { type: "text", text: "Synthetic answer" },
          {
            type: "tool-call",
            toolName: part.type.slice(5),
            toolCallId: part.toolCallId,
            input: JSON.stringify(part.input),
            providerMetadata: {
              google: { thoughtSignature: "synthetic-signature" },
            },
          },
        ]
      : [{ type: "text", text: "No tool" }],
    finishReason: { unified: part ? "tool-calls" : "stop" },
    usage: {
      inputTokens: { total: 3, noCache: 3 },
      outputTokens: { total: 10, text: 10 },
    },
    warnings: [],
  });
}

test("refinement recovers after unusable turns and replays saved answers, signatures and revisions once", async (t) => {
  const { ownerId, ownerCookie, setRequestCookie } = authFixture();
  setRequestCookie(ownerCookie);
  const { refineRequirementDraft } = await import("@/app/actions/exercises");
  const { createRequirementDraftFromIdea, findRequirementDraft } =
    await import("@/lib/exercises/requirement-drafts");
  const { id: draftId } = await createRequirementDraftFromIdea(
    ownerId,
    "Original idea"
  );
  const turns: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (...[input, init]: Parameters<typeof fetch>) => {
      turns.push(await new Request(input, init).text());
      switch (turns.length) {
        case 1:
        case 3: {
          return response();
        }
        case 2: {
          return response(question);
        }
        case 4: {
          return response(proposal);
        }
        default: {
          return response({ ...question, toolCallId: "follow-up" });
        }
      }
    }
  );
  const submit = (revision: number, action?: RefinementAction) =>
    refineRequirementDraft({
      draftId,
      revision,
      action: action ?? { type: "continue" },
    });
  const read = () => findRequirementDraft(draftId, ownerId);
  const first = await submit(0);
  assert.ok(!first.ok);
  assert.equal(first.error.code, "exercise.REFINEMENT_FAILED");
  assert.equal((await read())?.messages.length, 1);
  assert.deepEqual(await submit(1), { ok: true, revision: 3 });
  assert.equal((await read())?.status, "question");
  const stale = await submit(2);
  assert.ok(!stale.ok);
  assert.equal(stale.error.code, "exercise.DRAFT_CONFLICT");
  const answer = await submit(3, {
    type: "answer",
    toolCallId: question.toolCallId,
    answer: { freeText: "Ten trials", selected: [] },
  });
  assert.ok(!answer.ok);
  const interrupted = await read();
  assert.equal(interrupted?.revision, 4);
  assert.equal(interrupted?.status, "interrupted");
  assert.deepEqual(await submit(4), { ok: true, revision: 6 });
  const proposalDraft = await read();
  assert.equal(proposalDraft?.status, "proposal");
  assert.equal(
    proposalDraft?.messages.at(-1)?.parts.at(-1)?.type,
    proposal.type
  );
  assert.deepEqual(
    await submit(6, { type: "revise", feedback: "Change colors" }),
    { ok: true, revision: 8 }
  );
  assert.equal(turns.length, 5);
  assert.match(turns[4], /Original idea/u);
  assert.match(turns[4], /Change colors/u);
  assert.match(turns[4], /synthetic-signature/u);
  assert.equal(turns[4].match(/Ten trials/gu)?.length, 1);
  assert.doesNotMatch(turns[4], /No tool/u);
  const saved = await read();
  assert.equal(saved?.status, "question");
  assert.equal(saved?.messages.at(-1)?.parts[0]?.type, "reasoning");
});

test(
  "concurrent refinement actions isolate AI usage and keep provider failures private",
  { timeout: 8000 },
  async (t) => {
    const { ownerId, memberId, ownerCookie, memberCookie, setRequestCookie } =
      authFixture();
    const { refineRequirementDraft } = await import("@/app/actions/exercises");
    const { createRequirementDraftFromIdea, findRequirementDraft } =
      await import("@/lib/exercises/requirement-drafts");
    const { config } = await import("@/lib/config");
    const first = await createRequirementDraftFromIdea(
      ownerId,
      "Complete this turn"
    );
    const second = await createRequirementDraftFromIdea(
      memberId,
      "Fail this turn"
    );
    const started = Promise.withResolvers<undefined>();
    const resume = Promise.withResolvers<undefined>();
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
        if ((await request.text()).includes("Fail this turn")) {
          return Response.json(
            {
              error: {
                message: "synthetic provider body that must stay private",
              },
            },
            { status: 400 }
          );
        }
        started.resolve(undefined);
        await resume.promise;
        return response(question);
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
    const submit = (draftId: string) =>
      refineRequirementDraft({
        draftId,
        revision: 0,
        action: { type: "continue" },
      });
    setRequestCookie(ownerCookie);
    const success = submit(first.id);
    await started.promise;
    setRequestCookie(memberCookie);
    const failure = await submit(second.id);
    resume.resolve(undefined);
    assert.deepEqual(await success, { ok: true, revision: 2 });
    assert.ok(!failure.ok);
    assert.equal(failure.error.code, "exercise.REFINEMENT_FAILED");
    assert.doesNotMatch(JSON.stringify(failure), /synthetic provider body/u);
    assert.equal(gatewayFetch.mock.callCount(), 2);
    await finished.promise;
    const completed = events.find((event) => event.userId === ownerId);
    const failed = events.find((event) => event.userId === memberId);
    assert.ok(completed && failed);
    assert.equal(events.length, 2);
    assert.equal(completed.outcome, "completed");
    assert.equal(failed.outcome, "failed");
    assert.equal(failed.errorCode, "exercise.REFINEMENT_FAILED");
    assert.deepEqual(completed.draft, { id: first.id, revision: 1 });
    assert.deepEqual(failed.draft, { id: second.id, revision: 1 });
    assert.equal(failed.stage, "generate");
    assert.equal(completed.stage, "save_response");
    assert.notEqual(completed.requestId, failed.requestId);
    assert.match(JSON.stringify(completed.ai), /"totalTokens":13/u);
    assert.doesNotMatch(
      JSON.stringify(events),
      /synthetic provider body|Complete this turn|Fail this turn|Synthetic answer|synthetic-signature/u
    );
    assert.doesNotMatch(
      errorOutput.flat().map(String).join("\n"),
      /synthetic provider body/u
    );
    assert.equal(
      (await findRequirementDraft(first.id, ownerId))?.messages.length,
      2
    );
    assert.equal(
      (await findRequirementDraft(second.id, memberId))?.messages.length,
      1
    );
  }
);
