# Tests

- `unit/`: schemas, conversation state, and lifecycle behavior with injected dependencies.
- `integration/`: authentication, persistence, stream contracts, setup, sandbox isolation, and browser/server import boundaries. These use isolated in-memory databases or fakes, not your configured database.
- `e2e/`: Playwright application workflows using real authentication and server actions against a deployed Vercel preview.
- `app/exercises/<exercise-name>/<exercise-name>.spec.ts` (from the repository root): Playwright workflows specific to a built-in exercise.
- `support/`: shared test data, browser fixtures, preview configuration, and isolated integration fixtures.

Operational scripts belong in `scripts/`, not here.

## Running

Use the repository's Node and pnpm versions, install dependencies with `pnpm install --frozen-lockfile`, and run:

```bash
pnpm exec playwright install chromium
pnpm test:unit
pnpm test:integration
```

### Browser tests

Set `E2E_BASE_URL` to the HTTPS Vercel preview origin and provide its `E2E_TOKEN`. Add `VERCEL_AUTOMATION_BYPASS_SECRET` if Deployment Protection requires it. The preview must have its own database with synthetic data and catalog entries for the exercises under test. See [preview setup](../docs/deployment.md#pr-preview-tests).

`pnpm test:e2e` runs both Chromium projects. Use Playwright's options to select a project or a file:

```bash
pnpm test:e2e --grep @smoke
pnpm test:e2e --project=general
pnpm test:e2e --project=exercises
pnpm test:e2e app/exercises/color-sequence/color-sequence.spec.ts
```

On Linux, install browser system dependencies with `pnpm exec playwright install --with-deps chromium`.

Use `publicTest` for anonymous workflows. It provisions accounts only if the test requests `testRun`, for example to exercise the login form. Use `test` to start signed in as a professional. Call `await openAsStranger(url)` when ready to check another user's access in a separate browser context.

CI runs up to four workers, two per project. E2E-enabled previews allow 20 email sign-in attempts per IP per 10 seconds because parallel tests share the runner's IP address.

Each provisioned run gets two ordinary synthetic accounts and cleans them up in fixture teardown. Setup and cleanup use Node fetch: `E2E_TOKEN` is never attached to browser requests or Playwright request traces. Run IDs are recorded as `e2e-run` annotations for recovery after forced termination.

The `general` project covers authentication, organization membership, patient records, exercise reuse, shared runtime behavior and authoring. Authoring tests use the real draft actions and database. Only synthetic accounts on fixture-enabled previews receive deterministic requirements responses, including an initial unusable turn to exercise retry. Tests reload saved questions and proposals, rename and delete drafts, and check automatic recovery from competing answers in two tabs. Integration tests exercise the AI SDK with simulated gateway responses and check concurrent approval and rollback with synthetic assets.

The `exercises` project covers gameplay and results for all eight built-ins. Odd-One-Out and Visual Recognition use `mediaTest` to request three temporary image records owned by the run's synthetic professional. The browser stays anonymous. Playwright serves the images and intercepts semantic search and tag lookup, so the tests need neither paid embeddings nor a global tag index refresh. Gameplay reads the real records by database ID or run-specific tag.

Trusted, non-draft same-repository PRs run `@smoke` against the exact head commit's preview. For manual runs, select the current head branch of an open same-repository PR in **E2E Tests** and choose `full` (default), `smoke`, `general`, or `exercises`.

Selectors should use roles, labels, and visible text. Wait for observable state rather than sleeps. Playwright saves failure screenshots in `test-results/` and the HTML report in `playwright-report/`. Traces are disabled and privileged values are redacted from error reports to protect deployment bypass credentials.

Never use `pnpm run build` for test setup: it has database and snapshot side effects.

## Exercise E2E structure

In each built-in exercise spec, write at least one complete browser workflow as a single Playwright test with three named `test.step` blocks:

1. **Configure** — Open the configuration form, enter the settings for a short run, submit, and check that the exercise is ready to start.
2. **Execute** — Start the exercise, interact with the visible prompts as a player would, and complete the activity.
3. **Verify results** — Check that the exercise's results appear and that a meaningful outcome (such as the score or trial count) matches what the player did.

Use [Color Sequence's spec](../app/exercises/color-sequence/color-sequence.spec.ts) as the example. Keep exercise-specific interactions and assertions in the colocated spec, and shared runtime coverage under `tests/e2e/`. Add separate tests for cases that intentionally stop early, such as invalid configuration.

Keep each test body readable as a short sequence of player actions and expected outcomes. Extract longer interactions into named functions that take the same Playwright `page`. Define them below the tests, or in a sibling test helper file if the spec becomes hard to navigate. Keep simple actions and the assertions that explain the scenario inline.

## Future exercise verification

Reserve `<exercise-folder>/tests/verification.spec.ts` for verification derived from an approved brief and tied to a saved checkpoint. Application Playwright discovers built-in exercise specs directly in their exercise folders and excludes nested verification specs. A future reviewer will need separate discovery and isolated execution for those untrusted specs. No automated reviewer or clinical approval process is implemented by this suite.
