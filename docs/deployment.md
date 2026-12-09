# Kairo deployment guide

This guide describes the beta deployment topology:

```text
merge to main -> CI (frontend + backend) -> gated production workflow
                                      ├─ Neon migration job (GitHub production environment)
                                      ├─ Render API deployment -> specific deploy becomes live -> /api/v1/health/ready
                                      └─ Cloudflare Pages (frontend/dist)
```

Production deployment is intentionally disabled until `ENABLE_PRODUCTION_DEPLOYMENT=true` is configured as a GitHub repository variable and the checks below have been reviewed.

## Required resources

- A GitHub repository with Actions enabled.
- A Cloudflare Pages project for the frontend.
- A Render Web Service built from `backend/Dockerfile` with the repository root as its Docker build context.
- A Neon PostgreSQL database with the `vector` extension available.
- A Google Gemini API key if the application uses server-managed Gemini access.
- Optional Cloudflare R2 and Upstash Redis resources only if those integrations are enabled later. The current repository does not define R2 or Redis settings.

## GitHub configuration

Create these repository variables (or production-environment variables where noted):

| Variable | Value |
| --- | --- |
| `ENABLE_PRODUCTION_DEPLOYMENT` | Keep unset/false during review; set to `true` only when ready. |
| `CLOUDFLARE_PAGES_PROJECT_NAME` | Existing Cloudflare Pages project name. |
| `PRODUCTION_API_BASE_URL` | Public API base URL, including `/api/v1`, used at frontend build time. |
| `PRODUCTION_FRONTEND_URL` | Public Pages URL for the deployment environment link. |
| `PRODUCTION_BACKEND_URL` | Public Render service URL for the deployment environment link. |
| `PRODUCTION_BACKEND_HEALTHCHECK_URL` | Render URL ending in `/api/v1/health/ready`. |
| `RENDER_SERVICE_ID` | Existing Render Web Service ID, such as `srv-...`. |

Create these GitHub Actions secrets:

| Secret | Purpose |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Scoped token that can deploy the Pages project. |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account containing the Pages project. |
| `RENDER_API_KEY` | Protected Render API key with permission to create and retrieve deploys for `RENDER_SERVICE_ID`. |

Create this additional secret in the GitHub environment named `production-migrations`:

| Secret | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string used only by the migration job. |

Do not put application secrets in workflow files. `JWT_SECRET_KEY`, `KAIRO_ENCRYPTION_KEY`, and server-side provider credentials belong in Render's environment configuration. The migration job is the deliberate exception for `DATABASE_URL`; it reads the protected environment secret without printing it.

## Render Web Service configuration

Use the repository's `backend/Dockerfile`. Configure the existing service with:

- Root directory: repository root (leave this blank in Render).
- Dockerfile path: `backend/Dockerfile`.
- Health check path: `/api/v1/health/live`.
- Render Free does not provide pre-deploy commands, so leave that field unset.
- Use the Dockerfile's normal start command; it does not run migrations.

The image listens on Render's `PORT` value. Keep the existing Render service and database; do not create a duplicate service. The workflow's GitHub migration job runs before the Render API deployment, so no API replica independently migrates the database.

Set these application variables in Render:

`ENVIRONMENT=production`, `AUTO_CREATE_TABLES=false`, `DATABASE_URL`, `KAIRO_ENCRYPTION_KEY`, `JWT_SECRET_KEY`, `CORS_ORIGINS` (the exact Pages origin), `AI_PROVIDER=gemini`, `GEMINI_REQUEST_TIMEOUT_SECONDS`, and `FRONTEND_APP_URL`. Add `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, or other provider settings only when the corresponding integration is enabled. Keep all values in Render, never in workflow YAML.

## Cloudflare Pages configuration

Use the existing Pages project, with:

- Production branch: `main`.
- Root directory: `frontend` for dashboard builds, or repository root with the equivalent command below.
- Build command: `npm ci && npm run build`.
- Build output directory: `frontend/dist` from repository root, or `dist` when the root directory is `frontend`.
- Build variable: `VITE_API_BASE_URL` set to the public Render API URL ending in `/api/v1`.

The GitHub workflow deploys `frontend/dist` directly. `VITE_` values are public browser configuration; never place backend credentials in them.

## Migrations, first deployment, and rollback

1. Review the generated workflows and configure the secrets/variables above. Leave `ENABLE_PRODUCTION_DEPLOYMENT` unset while reviewing.
2. Configure `DATABASE_URL` only in the protected `production-migrations` GitHub environment. Do not add it to repository variables, workflow YAML, or Render logs.
3. Merge to `main` and confirm CI passes. The production jobs remain skipped until the gate is enabled.
4. Set `ENABLE_PRODUCTION_DEPLOYMENT=true`, then use `workflow_dispatch` for the first controlled deployment. Later pushes to `main` deploy automatically after CI.
5. The workflow applies `uv run alembic upgrade head` from `backend/` using the Neon connection string, then asks Render's API to deploy the exact Git commit. A migration failure stops before Render is contacted.
6. The workflow polls the specific Render deployment ID until it is `live`, fails on Render terminal failure states or timeout, and only then checks `/api/v1/health/ready`. It deploys the frontend only after those checks pass.
9. For an application rollback, redeploy the previous known-good commit. For a schema rollback, use a reviewed backward migration only when it is non-destructive and compatible with the running application; restore from the database provider's backup for data-loss scenarios.

Migrations must be additive and backward-compatible where possible: deploy schema support first, then code that depends on it, and remove old columns only in a later release.

## Hybrid RBAC, First Owner Bootstrap & Recovery

Kairo separates **platform-level roles** (`OWNER`, `ADMIN`, `USER`) from **workspace-level roles** (`Owner`, `Admin`, `Member`, `Viewer`). Public registration (`/api/v1/auth/register`) always creates a platform `USER` with `Owner` membership only inside their newly created workspace. Self-service profile updates cannot modify roles.

### Seeding System Roles & Permissions

Migration `0011_hybrid_rbac` idempotently seeds all platform/workspace permissions and system roles, and backfills existing user assignments safely without promoting any workspace owner to Platform Owner. To verify or re-seed idempotently:

```bash
cd backend
uv run python -m kairo_api.cli seed-rbac
```

### Bootstrapping the First Platform Owner

The first Platform Owner must never be created through public registration or HTTP endpoints. Provision an Owner using the CLI against an **existing verified, active account**:

1. Register or verify the target account normally (`POST /api/v1/auth/register`).
2. From a secure deployment shell with production `DATABASE_URL`, `KAIRO_ENCRYPTION_KEY`, and `JWT_SECRET_KEY` configured:

```bash
cd backend
# Development / staging:
uv run python -m kairo_api.cli bootstrap-owner --email owner@yourdomain.com

# Production (explicit confirmation flag required):
uv run python -m kairo_api.cli bootstrap-owner --email owner@yourdomain.com --confirm-production
```

3. Re-running the command for the same account is idempotent. Every bootstrap event is recorded in `audit_logs` (`OWNER_BOOTSTRAPPED`), and existing tokens for that user are rotated via `auth_version` so they must sign in again to receive refreshed Owner permissions.

### Role Assignment & Emergency Owner Recovery

- **Role assignments & custom roles:** Platform Owners manage platform Admins, custom roles, permission assignments, and platform security policies from `/admin` (`GET/POST/PATCH/PUT /api/v1/admin/*`). Last active Owner demotion or suspension is blocked by the backend (`LAST_OWNER_PROTECTED`).
- **Account recovery:** If all Owner sessions are revoked or compromised, revoke sessions from an authorized Owner account or promote a verified recovery Owner via `python -m kairo_api.cli bootstrap-owner --email recovery-owner@yourdomain.com --confirm-production`, then review `GET /api/v1/admin/audit-logs`.

The Render API deployment path requires `RENDER_API_KEY` and `RENDER_SERVICE_ID`. A deploy-only API key is preferred; it must be allowed to trigger and retrieve deploys for the existing service. The older `RENDER_DEPLOY_HOOK_URL` is no longer used because a deploy hook does not provide a reliable deployment ID for status tracking in all queueing cases.

Render Free limitations: there is no pre-deploy command, so the migration job consumes GitHub Actions time and must be protected with environment approval/restrictions. If Render returns `202` because another deployment is already in progress, no deployment ID is available for safe correlation; this workflow fails instead of polling an unrelated deployment. Re-run it after the competing deployment finishes.

## Troubleshooting

- **CI fails in frontend:** reproduce with `cd frontend && npm ci && npm run lint && npm run typecheck && npm test -- --run && npm run build`.
- **CI fails in backend:** reproduce with `cd backend && uv sync --locked --dev && uv run ruff check src tests && uv run pytest -q`.
- **Render health check fails:** verify `DATABASE_URL`, `CORS_ORIGINS`, Fernet/JWT values, the `PORT` setting, and that the Neon database has pgvector enabled.
- **Migration fails:** inspect the GitHub migration job logs and Alembic revision graph; do not run migrations concurrently from replicas. Fix forward with a reviewed migration where possible; never reset, drop, or recreate production tables.
- **Render deployment status cannot be read:** verify `RENDER_API_KEY` has deploy/retrieve permission for `RENDER_SERVICE_ID`; the workflow intentionally fails rather than falling back to an old health response.
- **Cloudflare deploy fails:** verify the API token is scoped to the correct account/project and that the Pages project name and account ID match.
- **Frontend calls the wrong API:** verify `PRODUCTION_API_BASE_URL` and the Pages build variable; Vite embeds it at build time.

Workflow logs are available in GitHub under Actions. Secrets are passed through environment variables and are not echoed by the workflows.
