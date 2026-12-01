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

To review a saved version, select it in the exercise editor and choose **Revisión funcional → Ejecutar revisión funcional**. The reviewer tries the exercise in a browser and compares what happens with the agreed brief and any changes saved through that version. The report records its observations, how to reproduce them, and screenshots when useful.

Anyone with the temporary preview URL can open it while the preview is running. Reports and screenshots are available only to users who can edit the exercise. Reviews are advisory and do not establish clinical suitability or approve publication.

To enable reviews, apply the database migrations and follow the [preview and evidence storage setup](environment-variables.md#remote-workspaces-and-previews).

### Browser review smoke test

From the linked Vercel project, run the smoke test with an exercise base snapshot to check whether the browser detects a scoring regression in a synthetic exercise:

```bash
vercel env run -- pnpm exec tsx scripts/agent-browser-review-spike.ts snap_exercise_base
```

Add `--pi` or `--pi-word-category` to run an agent review of the corresponding fixture. These modes require `AGENT_BROWSER_SNAPSHOT_ID` and use metered AI Gateway inference. The smoke test uses temporary public previews and does not need the app database.
