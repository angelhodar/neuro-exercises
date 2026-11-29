# Agents and previews

Two agents support exercise authoring. Their responsibilities are deliberately separate.

## Requirements agent

This agent helps turn an initial idea into an agreed brief. It asks clarifying questions as needed, with no fixed question count, and proposes a specification once the requirements are clear. If the author requests changes before implementation, the agent can ask follow-up questions about that feedback.

Submitted conversations are saved as private drafts so the author can return later. Unsubmitted text is not saved. Saved drafts support continuing the work, not replaying an interrupted live response exactly.

When the model provides a reasoning summary, the author can expand it in the conversation.

## Implementation agent

This agent builds and refines the exercise from the approved brief. It follows the project's existing exercise conventions and produces a short user-facing summary of changes.

An editing workspace preserves continuity between iterations. Completed work is checked and saved as a checkpoint before being offered for preview. These checks catch structural and code problems; they do not establish functional or clinical correctness.

Other AI features support media, descriptions, search, and speech. Model choices and tooling are implementation details and may change without changing these responsibilities.

## Preview lifecycle

- A **base snapshot** provides a prepared starting environment.
- An **implementation workspace** supports ongoing edits.
- A **preview** lets the author try a saved version separately from editing.

Each independent database/environment needs a unique stable `SANDBOX_NAMESPACE`. Stored editing state from another environment is rejected rather than silently resumed. Existing or copied database references may need an explicit reset; see [deployment](deployment.md).

Generated code remains untrusted. Isolated execution helps protect the application host, but prompt instructions are not a hard permission boundary, and shared service credentials still need careful handling.

## Functional review

An operator-run experiment tests whether an agent can play a synthetic exercise in a browser and report functional problems. Automatic reviews of generated drafts are not integrated into authoring. Functional findings are advisory and do not establish clinical suitability.

### Browser review smoke test

The developer smoke test plays a synthetic exercise in a disposable preview and checks that the browser can detect a scoring regression. Run it from the linked Vercel project. Build the browser snapshot separately from the exercise base snapshot:

```bash
pnpm exec tsx scripts/create-agent-browser-snapshot.ts
```

Use the printed `AGENT_BROWSER_SNAPSHOT_ID` for the browser, and pass an exercise base snapshot ID as the argument:

```bash
AGENT_BROWSER_SNAPSHOT_ID=snap_browser \
  pnpm exec tsx scripts/agent-browser-review-spike.ts snap_exercise_base
```

The browser snapshot expires after 30 days. Rebuild it after a browser dependency update or before expiry. The smoke test can also run with `AGENT_BROWSER_SNAPSHOT_ID` unset, which installs the browser from scratch. The preview URL is publicly reachable while the test runs; use only the synthetic fixture.

### Headless Pi experiment

Use `--pi` to give Pi the same brief for the original and modified fixtures. Pi runs inside the browser VM and uses a local agent-browser MCP server with a limited set of browser actions. Each run starts a fresh browser session on the assigned preview. The script prints the validated JSON reports and checks their scores against the results shown by the preview.

From the linked Vercel project, run:

```bash
AGENT_BROWSER_SNAPSHOT_ID=snap_browser \
  vercel env run -- pnpm exec tsx scripts/agent-browser-review-spike.ts snap_exercise_base --pi
```

This mode requires a browser snapshot and uses metered AI Gateway inference. The launcher uses `AI_GATEWAY_API_KEY` or the project `VERCEL_OIDC_TOKEN` and brokers it through the browser VM's egress policy. Pi gets a placeholder rather than the credential itself. The experiment only uses the synthetic Color Sequence fixture.
