# Local development

Use the Node version specified in `.nvmrc`, the pnpm version pinned in `package.json`, and Docker Compose. The local database includes PostgreSQL and the extension needed for semantic media search.

Keep development data separate from production and use synthetic patient information.

## First setup

Install pnpm using the [standalone installer](https://pnpm.io/installation#using-a-standalone-script) and make sure `pnpm` is on your `PATH`.

```bash
fnm install
fnm use
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d --wait
```

Do not overwrite an existing `.env`; add missing settings manually instead. Set `BETTER_AUTH_SECRET` to a fresh value generated with `openssl rand -base64 32`. Verify that `DATABASE_URL` points to your development database, then run:

```bash
pnpm run db:migrate
```

The example configuration matches the local database service. If using your own PostgreSQL installation, it must support the vector-search extension.

## First administrator

Public sign-up is disabled. Verify that `DATABASE_URL` points to your development database. Set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, and a unique `BOOTSTRAP_ADMIN_PASSWORD` (12–128 characters) in the ignored environment file:

```bash
pnpm run db:bootstrap-admin
pnpm run dev
```

Sign in at <http://localhost:3000/login> and remove the bootstrap credentials afterward. Create subsequent accounts through the administration UI. Bootstrap does not seed organizations, exercises, or media; existing exercise implementations can be registered through the dashboard.

## External features

Basic account/database work does not need every external service. AI authoring, media, speech, and remote previews require the corresponding [environment variables](environment-variables.md).

Before using generation or previews, choose a unique stable `SANDBOX_NAMESPACE` for your database, such as `local-angel`. Never share it with production or another independent development database.

Remote previews use a published source revision, not your uncommitted local changes. The example selects `main`; choose another published revision deliberately when needed.

## Everyday commands

Ultracite runs type-aware Oxlint (with the tsrs backend) and Oxfmt for `check` and `fix`. Oxfmt sorts Tailwind classes using the app stylesheet. `ts-check` runs the TypeScript compiler separately. In VS Code, install the Oxc extension (`oxc.oxc-vscode`) to use the workspace formatter.

```bash
pnpm run dev
pnpm run check
pnpm run ts-check
pnpm run fix <changed-paths>
```

## Regression tests

```bash
pnpm test:unit
pnpm test:integration
```

Unit and integration tests run without a development database. `pnpm test:e2e` runs Playwright against a [configured Vercel preview](deployment.md#manual-pr-preview-smoke-tests) using synthetic data. It does not need Docker or a local app server.

Contributor testing conventions are in [the test guide](../tests/README.md).

**Do not treat `pnpm run build` as a harmless check:** it applies migrations to the configured database. Confirm targets before database maintenance.

## Application logs

Instrumented operations emit a structured event locally to `.evlog/logs/` and on Vercel to runtime logs. Local files are ignored by Git. Search the events by `requestId`, `operation`, or `errorCode`. A streamed request can have HTTP status `200` and a failed or cancelled turn; check `outcome` as well as `status`.

HTTP events record the actual pathname without query strings. Paths containing share or password-reset tokens are masked.

Functional review returns `202` when it accepts a run. Use `reviewId` or the child event's `_parentRequestId` to find the outcome after the response.

The admin bootstrap and snapshot commands use plain console output. When snapshot preparation runs during deployment, its output appears in the Vercel build log.

Log only the metadata needed to diagnose an operation. Server failures can include stack frames in `error.stack` and safe cause details such as an upstream HTTP status in `errorCause`. Leave raw error messages, patient data, auth credentials, share tokens, prompts, and model output out of logs. Application errors expose a stable code; the browser supplies the Spanish message.

## Stopping and troubleshooting

`docker compose stop` preserves local database data. If the database port is occupied, change the host port and connection URL together. Missing vector support usually means the database image or installation lacks the required extension.

Standalone scripts load `.env`; keep shared local settings there rather than only in a Next.js-specific environment file. For legacy/copied workspace references or shared-service concerns, follow [deployment](deployment.md).
