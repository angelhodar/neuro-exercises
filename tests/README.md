# Tests

- `unit/`: schemas, conversation state, and lifecycle behavior with injected dependencies.
- `integration/`: authentication, persistence, stream contracts, setup, sandbox isolation, and browser/server import boundaries. These use isolated in-memory databases or fakes, not your configured database.
- `e2e/`: Playwright application workflows using real authentication and server actions against a deployed Vercel preview.
- `app/exercises/<exercise-name>/<exercise-name>.spec.ts` (from the repository root): Playwright workflows specific to a built-in exercise.
- `support/`: browser fixtures, preview configuration, and authentication helpers.

Operational scripts belong in `scripts/`, not here.

## Running

Use the repository's Node and pnpm versions, install dependencies with `pnpm install --frozen-lockfile`, and run:

```bash
pnpm exec playwright install chromium
pnpm test:unit
pnpm test:integration
```

### Browser tests

Set `E2E_BASE_URL` to the HTTPS Vercel preview origin and provide its `E2E_TOKEN`. Add `VERCEL_AUTOMATION_BYPASS_SECRET` if Deployment Protection requires it. The preview must have its own database with synthetic data. Register Color Sequence for the general exercise smoke tests, or register the exercises covered by the specific gameplay specs you select. See [preview setup](../docs/deployment.md#manual-pr-preview-smoke-tests).

`pnpm test:e2e` runs both Chromium projects. Use Playwright's options to select a project or a file:

```bash
pnpm test:e2e --project=general
pnpm test:e2e --project=exercises
pnpm test:e2e app/exercises/color-sequence/color-sequence.spec.ts
```

On Linux, install browser system dependencies with `pnpm exec playwright install --with-deps chromium`.

Every browser test provisions two ordinary synthetic accounts through the protected setup endpoint and cleans its run through the cleanup endpoint in fixture teardown. Setup and cleanup use Node fetch: `E2E_TOKEN` is never attached to browser requests or Playwright request traces. Run IDs are recorded as `e2e-run` annotations for recovery after forced termination. Browser contexts and accounts are isolated between tests.

The `general` project covers authentication, organizations, patients, and shared exercise flows. It uses Color Sequence to check configuration, runtime startup and redirects, and reuse without playing the activity. The `exercises` project covers exercise-specific behavior, gameplay, and results. Authoring and service failure cases are covered by unit and integration tests.

PR CI runs lint, type checks, unit tests, and integration tests. The manual **E2E Tests** workflow runs only the `general` project. Select an open, same-repository PR's current head branch; the workflow waits for that commit's preview before running Playwright.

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
