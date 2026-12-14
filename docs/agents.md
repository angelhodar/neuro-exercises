# Agents and previews

Two agents support exercise authoring. Their responsibilities are deliberately separate.

## Requirements agent

This agent helps turn an initial idea into an agreed brief. It asks clarifying questions as needed, with no fixed question count, and proposes a specification once the requirements are clear. If the author requests changes before implementation, the agent can ask follow-up questions about that feedback.

The author sees each complete question or proposal once it has been saved. The history shows the original idea, answers and requested changes. Opening a private draft restores the last saved step without starting a new model request. Unsubmitted text is not saved.

When the model provides a reasoning summary, the author can expand it in the conversation.

## Implementation agent

This agent builds and refines the exercise from the approved brief. It follows the project's existing exercise conventions and produces a short user-facing summary of changes.

An editing workspace preserves continuity between iterations. Completed work is checked and saved as a checkpoint before being offered for preview. These checks catch structural and code problems; they do not establish functional or clinical correctness.

Only one edit can run per exercise at a time. If the agent loses its workspace lock, it stops editing. After a failed or cancelled edit, the next attempt starts with a fresh agent session and restores the last successful checkpoint. If there is no checkpoint yet, it starts from the prepared base environment. Partial edits are discarded.

Other AI features support media, descriptions, search, and speech. Model choices and tooling are implementation details and may change without changing these responsibilities.

## Preview lifecycle

- A **base snapshot** provides a prepared starting environment.
- An **implementation workspace** supports ongoing edits.
- A **preview** lets the author try a saved version separately from editing.

Restoring a checkpoint for editing, preview, or functional review replaces the exercise folder with the saved files. Files from a different version are not carried over.

When no usable base snapshot exists, authoring can prepare a new one. If the snapshot lookup fails, the operation reports the failure and can be retried.

Each independent database/environment needs a unique stable `SANDBOX_NAMESPACE`. Stored editing state from another environment is rejected rather than silently resumed. See [deployment](deployment.md#existing-or-copied-databases) for copied databases.

Generated code remains untrusted. Isolated execution helps protect the application host, but prompt instructions are not a hard permission boundary, and shared service credentials still need careful handling.

## Functional review

To review a saved version, select it in the exercise editor and choose **Revisión funcional → Ejecutar revisión funcional**. The reviewer tries the exercise in a browser and compares what happens with the agreed brief and any changes saved through that version. The report records its observations, how to reproduce them, and screenshots when useful.

Anyone with the temporary preview URL can open it while the preview is running. Reports and screenshots are available only to users who can edit the exercise. Reviews are advisory and do not establish clinical suitability or approve publication.

To enable reviews, apply the database migrations and follow the [preview and evidence storage setup](environment-variables.md#remote-workspaces-and-previews).

### Manual browser review setup

From the linked Vercel project, set `AGENT_BROWSER_SNAPSHOT_ID` and pass an exercise base snapshot ID:

```bash
vercel env run -- pnpm exec tsx scripts/agent-browser-review-spike.ts snap_exercise_base
```

The script serves a synthetic Color Sequence exercise in one sandbox, then opens it with agent-browser in another. It prints the temporary public preview URL and commands to start Pi interactively and stop both sandboxes. Setup does not need the app database or run inference. Pi uses AI Gateway when you prompt it. Both sandboxes time out after 10 minutes by default.
