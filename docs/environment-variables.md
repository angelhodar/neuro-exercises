# Environment variables

Use [`.env.example`](../.env.example) as a starting point. Never commit real secrets. Standalone scripts load `.env` locally and skip it when `VERCEL` is set, using the environment variables provided by Vercel. Restart processes after changes.

## Application and database

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Connection to the intended database. Use local development data or a separate preview database, not production data. |
| `DATABASE_DRIVER` | Optional `postgres` or `neon` override; otherwise inferred from the database host. The local example uses `postgres`. |
| `BETTER_AUTH_SECRET` | Stable random authentication secret of at least 32 characters. |
| `BETTER_AUTH_URL` | The application's canonical authentication origin, including protocol. Set for local development and production. Leave unset for Vercel previews that use their generated hostnames. |
| `BETTER_AUTH_BASE_URL` | Legacy fallback; prefer `BETTER_AUTH_URL`. |

With Vercel system environment variables enabled, previews without an explicit auth origin use `VERCEL_URL` and `VERCEL_BRANCH_URL` as their allowed HTTPS auth hosts. For a preview served on a custom domain, set a branch-scoped `BETTER_AUTH_URL` matching that domain.

## Feature services

| Variable | Purpose |
| --- | --- |
| `AI_GATEWAY_API_KEY` | AI service access for authoring and supporting features, including generated speech. Vercel deployments can use OIDC instead. |
| `BLOB_STORE_ID` | Public Vercel Blob store for media and checkpoints. Writes and deletes use Vercel OIDC. |
| `BLOB_WEBHOOK_PUBLIC_KEY` | Public store's webhook verification key, supplied by the Vercel Blob connection for presigned browser uploads. |
| `NEXT_PUBLIC_BLOB_URL` | Public base URL matching that storage account. Browser-visible, not a secret. |
| `SERPER_API_KEY` | Web image search. |

Only configure services needed for the features you use. Shared credentials do not imply isolated development/production resources.

### AI model overrides

These are optional server-side settings. Use an [AI Gateway model ID](https://vercel.com/ai-gateway/models) in `provider/model` format, or leave the variable unset to use the app's default.

| Variable | Used for |
| --- | --- |
| `AI_IMAGE_MODEL` | Media generation and editing, and exercise thumbnails. Use a model that supports image editing and the requested image size. |
| `AI_SPEECH_MODEL` | Exercise narration. Use a speech model that supports Spanish, the configured voice, and MP3 output. |
| `AI_METADATA_MODEL` | Exercise metadata and media image analysis. Use a model that accepts image input and supports structured output. |
| `AI_REQUIREMENTS_MODEL` | The requirements agent. Use a text model with tool calling. |
| `AI_IMPLEMENTATION_MODEL` | The implementation agent. Use a model supported by Pi for tool use through AI Gateway. |
| `AI_REVIEW_MODEL` | Functional review and its manual review script. Use a Pi-compatible model that supports tool use through AI Gateway's Anthropic Messages API. |

## Remote workspaces and previews

| Variable | Purpose |
| --- | --- |
| `VERCEL_OIDC_TOKEN` | Remote Sandbox authentication, supplied by the platform or obtained for local development. Local tokens are short-lived. |
| `SANDBOX_NAMESPACE` | Unique, stable identifier per independent database/environment. Required locally and in production, e.g. `local-angel` or `production`. Optional in Vercel previews: when unset, derived from the project and Git branch. Explicit values use 1–24 lowercase letters/digits/hyphens with alphanumeric ends. |
| `SANDBOX_BRANCH` | Optional published source revision for creating the prepared preview environment. |
| `SANDBOX_NAME` | Optional existing sandbox to use when creating a snapshot. |
| `REPO_URL` | Optional HTTPS Git URL used to create exercise base snapshots. Defaults to this project's repository. |
| `SANDBOX_PROJECT_DIR` | Optional absolute path to the checkout inside exercise sandboxes. Defaults to `/vercel/neuro-exercises`; update it if the checkout location changes. |
| `AGENT_BROWSER_SNAPSHOT_ID` | Prepared snapshot with agent-browser, Chrome, and Pi for functional reviews. Create it with `pnpm run sandbox:snapshot:agent-browser` in the intended Vercel project, then set this variable to the ID it prints. Rebuild any older snapshot that does not include Pi, and replace snapshots before they expire. |
| `PRIVATE_BLOB_STORE_ID` | ID of a separate **private** Vercel Blob store connected to this environment. The reviewer uses Vercel OIDC to store and read report screenshots. |

Use the platform's project-linking/authentication flow for local Sandbox access. Importing remote environment settings can overwrite local database configuration; verify the result carefully.

Set repository and checkout overrides before creating base snapshots and workspaces. Existing sandboxes and snapshots retain their original checkout.

For local media uploads and checkpoint saves, connect the public Blob store to Development and use a valid `VERCEL_OIDC_TOKEN` from the linked project. The public store's `BLOB_STORE_ID` and `NEXT_PUBLIC_BLOB_URL` must refer to the same store.

For review evidence, connect the private Blob store with the `PRIVATE_BLOB` environment-variable prefix. This creates `PRIVATE_BLOB_STORE_ID` alongside the public store's `BLOB_STORE_ID`. For example, from the intended linked Vercel project:

```bash
vercel storage create review-evidence --type blob --access private
vercel storage connect review-evidence --prefix PRIVATE_BLOB --environment development --yes
```

For an existing connection using the `PRIVATE` prefix, update it to `PRIVATE_BLOB` before deploying this change. Use `vercel storage update review-evidence --prefix PRIVATE_BLOB` for the store and project you intend to update, then refresh local environment variables if Development is connected.

Connect only the environments that should run reviews. For local reviews, the store must be connected to Development and the app must have a valid `VERCEL_OIDC_TOKEN` from the linked project.

Do not use a single namespace for all previews or change it on every deployment. See [deployment](deployment.md#existing-or-copied-databases) for copied databases.

For automatic preview namespaces, enable Vercel's system environment variables. `VERCEL_ENV=preview`, `VERCEL_PROJECT_ID`, and `VERCEL_GIT_COMMIT_REF` must be available at build and runtime. The derived `preview-` namespace is stable across redeployments and PR creation and differs between projects/branches. Missing metadata fails closed; non-Git previews can use an explicit unique namespace. Remove any shared Preview-scoped `SANDBOX_NAMESPACE` to enable derivation.

Preview-specific and deployment-provided settings are managed by the runtime. Do not copy them into ordinary local configuration without understanding their purpose. Never inject application secrets into generated exercises or browser-visible variables.

## One-time provisioning

`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, and `BOOTSTRAP_ADMIN_PASSWORD` are used only for initial administrator provisioning. There are no default administrator credentials. Remove these values after use; see [local development](local-development.md).

## PR preview smoke tests

| Variable | Purpose |
| --- | --- |
| `E2E_TOKEN` | Server-only random secret of at least 32 characters, shared with the trusted test runner. Configure only in the deployment's **Preview** scope and as a GitHub Actions secret. Never use a public-prefixed variable or configure this in production. |
| `E2E_BASE_URL` | Required test-runner-only HTTPS origin of the deployed PR preview. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Optional test-runner-only secret for Vercel Deployment Protection. This bypasses deployment protection, not application login or fixture authorization. |

Generate `E2E_TOKEN` with `openssl rand -hex 32`. Deployed fixture endpoints also require the platform's `VERCEL_ENV=preview` and a namespace beginning with `preview-`, either automatically derived or explicitly configured. See [deployment](deployment.md) for setup, cleanup, and manually running the preview workflow.
