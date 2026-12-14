# Deployment and environments

## Separate data, deliberate access

Use local PostgreSQL for development, a dedicated hosted database branch for each PR preview, and a separate production database. Configure the correct application origin and secrets in each environment.

AI, Sandbox, and media services are currently shared across environments. A preview label or separate database does not automatically isolate their assets, budgets, or permissions. Stronger production boundaries may require separate projects, storage, and scoped credentials.

## Builds and prepared environments

Vercel uses its built-in dependency installer. Sandbox snapshots use the pnpm bundled with the Node image to select the version pinned in `package.json` and install with a frozen lockfile.

**The build command applies database migrations before building the app.** Review changes, verify the target database, and consider recovery before deployment. Rolling back the application does not automatically roll back its data.

Remote exercise previews start from prepared snapshots of published source code. The Vercel build prepares the exercise base snapshot on `main`; the agent browser snapshot is created separately for functional reviews. Uncommitted local work is not automatically included.

Build a new base snapshot if the current one predates the pnpm migration.

```bash
pnpm run sandbox:snapshot
```

Confirm source revision and service access before invoking remote operations.

## Sandbox namespaces

Every independent database/environment needs a unique stable `SANDBOX_NAMESPACE`:

- Local developer database: `local-angel`.
- PR preview database: automatically derived from the Vercel project and Git branch when `SANDBOX_NAMESPACE` is unset; an explicit unique value remains supported.
- Production database: `production`.

This keeps editing workspaces, agent sessions, and previews from colliding when separate databases contain the same exercise IDs. Keep the value stable across deployments, and do not reuse a single value for every developer or PR.

Enable Vercel's system environment variables and leave `SANDBOX_NAMESPACE` unset in the Preview scope to use automatic derivation. It requires `VERCEL_PROJECT_ID` and `VERCEL_GIT_COMMIT_REF`; missing metadata fails closed. Each branch must correspond to one independent database environment. Namespaces do not isolate database data. Renaming a branch, moving projects, or switching from an explicit namespace changes the identity and can leave existing workspaces unusable.

Stored workspace references from another namespace are rejected. Foreign preview references are replaced with a new preview of the saved version. Namespacing prevents accidental collisions; it is not access control against shared credentials or a wrongly reused namespace.

## Existing or copied databases

For a fresh database, set its unique namespace before generation. A copied database can still contain workspace references to its source environment even if the remote sandboxes no longer exist. Those references require separate database maintenance before generation can resume. Keep the target namespace distinct from the source.

## Before release

Verify database isolation, namespace, authentication settings, and service access. Run the project's checks and regression tests, review exercise behavior manually, and confirm media/privacy expectations. Consult [known gaps](known-gaps.md) before expanding access or using real patient data.

## PR preview tests

The **E2E Tests** workflow runs smoke tests when a non-draft PR is opened, updated, reopened, or marked ready. Automatic runs require a same-repository branch and an author who is an owner, member, or collaborator. The smoke suite checks login, synthetic patient records and privacy, presets, templates, and a complete Color Sequence exercise. Other PR checks cover lint, types, unit tests, and integration tests.

Before running preview tests:

1. Verify that each PR preview uses its own database branch, containing synthetic data rather than real patient records. Enable Vercel's system environment variables for [preview authentication](environment-variables.md#application-and-database) and leave Preview `SANDBOX_NAMESPACE` unset for automatic project/branch isolation, or supply an explicit unique `preview-` namespace.
2. Provide a Color Sequence catalog entry for smoke tests and the `general` project. The full suite needs entries for all built-in exercises. Image tests create their own temporary media records.
3. Generate `E2E_TOKEN` with `openssl rand -hex 32`. Set the same value in Vercel's **Preview** environment scope and GitHub Actions secrets. Do not configure it in Production.
4. If Deployment Protection is enabled, provide its automation bypass secret to GitHub Actions as `VERCEL_AUTOMATION_BYPASS_SECRET`.
5. Enable the Vercel GitHub deployment integration and make **E2E Tests** available on the default branch. Only trusted contributors should have write access to branches that run with test secrets.

Enabling test fixtures also raises the email sign-in rate limit for everyone on that preview so parallel tests can share a runner. Keep these previews isolated and restrict access with Deployment Protection. Production and previews without enabled fixtures retain the default limits.

For a manual run, choose **Run workflow**, select the head branch of an open same-repository PR and choose `full` (default), `smoke`, `general`, or `exercises`. Both automatic and manual runs wait for a successful Vercel `Preview` deployment for the exact PR head commit. Lookup requires Vercel's GitHub bot and an HTTPS `*.vercel.app` origin. Forks and non-PR targets are rejected before the test step receives secrets.

For an explicitly authorized preview, set `E2E_BASE_URL` and `E2E_TOKEN` in the test runner's environment, then run `pnpm test:e2e --grep @smoke` or `pnpm test:e2e` for the full suite. Playwright connects to the deployed preview without starting Docker or migrating a database.

### Synthetic setup and cleanup

`POST /api/e2e/setup` and `DELETE /api/e2e/cleanup` require `Authorization: Bearer <E2E_TOKEN>` and a JSON body of `{ "runId": "<UUID>" }`. They are unavailable in production and when not configured. Setup creates exactly two ordinary, unverified synthetic accounts; it cannot provision administrators, choose arbitrary account identities, promote existing users, or reset passwords. This is not public sign-up or account recovery.

Setup accepts an optional `"withDraft": true` to seed a private draft with two pending questions. On fixture-enabled previews, synthetic accounts use deterministic requirements responses instead of paid inference. This applies only to requirements discovery, not exercise implementation.

Setup also accepts an optional `"withMedia": true` to create three fixed synthetic image records with run-specific tags. The browser supplies the images. Cleanup removes these records only for the matching synthetic owner and run. Neither operation uploads or deletes files.

Only tests that need accounts provision them, each with a separate run ID. Account identities are bound to the run, environment namespace, and token. Cleanup is idempotent and deletes those exact synthetic accounts, exercises and organizations they created, and dependent database records. Membership alone does not make an organization eligible for deletion. Cleanup never performs a global reset, deletes another run's data, or removes remote media, blobs, or sandboxes. A changed/promoted account is not deleted as an ordinary fixture.

Normal test teardown cleans its run even when an assertion fails. A forcibly terminated runner may leave fixtures; recover its run ID from the test report's `e2e-run` annotation and invoke the protected cleanup endpoint against the same preview. Clean old runs before rotating the token or changing the namespace, since their identities cannot be recovered with different settings.

The privileged fixture token is sent only by the Node test runner, not browser requests. Deployed browser traces are disabled, and privileged credentials are redacted from error reports, to avoid retaining Deployment Protection credentials in artifacts; screenshots and failure reports remain available.
