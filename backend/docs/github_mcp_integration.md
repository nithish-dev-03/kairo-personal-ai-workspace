# GitHub MCP Integration for Kairo

Kairo connects to GitHub's official remote MCP server (`https://api.githubcopilot.com/mcp/`) using the official `mcp` Python SDK over **Streamable HTTP** (`mcp.client.streamable_http.streamable_http_client`).

---

## Architecture & Security Controls

1. **Trusted Fixed Remote Endpoint**
   - Only `https://api.githubcopilot.com/mcp/` (`GITHUB_MCP_ENDPOINT`) is permitted. Models and users cannot supply arbitrary external MCP URLs (`validate_trusted_github_endpoint`).
2. **Encrypted Credential Storage**
   - Access tokens (and OAuth refresh tokens where provided) are encrypted at rest using Kairo's Fernet key (`KAIRO_ENCRYPTION_KEY`) in the `mcp_credentials` table, separate from `mcp_integrations`.
   - Credentials are never returned by API endpoints, never persisted in frontend `localStorage`/`sessionStorage`, and automatically redacted (`redact_secrets`) from error messages and logs.
3. **Server-Side Read-Only Enforcement & Confirmation Gates**
   - Initial connections enable `readonly_mode = true` (`X-MCP-Readonly: true` header sent to GitHub MCP) and enable **only read-only tools** by default.
   - Write and admin/destructive tools default to disabled, require disabling server read-only mode + explicit enablement, and pause inside AI Assistant with a signed, single-use confirmation card (`approved_action_tokens`) before mutating GitHub state.
4. **Per-User & Workspace Isolation**
   - Every integration, credential, discovered tool, and activity log row is scoped to `(workspace_id, user_id)` and checked on all CRUD, discovery, and tool execution paths.

---

## Configuration

### Environment Variables (`backend/.env`)

- `GITHUB_MCP_ENDPOINT`: Fixed to `https://api.githubcopilot.com/mcp/`
- `MCP_REQUEST_TIMEOUT_SECONDS`: Streamable HTTP request/session timeout (default `30`)
- `FRONTEND_APP_URL`: Frontend base URL for safe OAuth redirects (default `http://localhost:5173`)
- `GITHUB_OAUTH_CLIENT_ID` *(optional)*: GitHub OAuth App / GitHub App client ID
- `GITHUB_OAUTH_CLIENT_SECRET` *(optional)*: GitHub OAuth App / GitHub App client secret
- `GITHUB_OAUTH_REDIRECT_URI` *(optional)*: OAuth callback URI (defaults to `<FRONTEND_APP_URL>/integrations/github`)

### Option A: OAuth Authorization (PKCE)

When `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` are configured:
1. Open **Integrations -> Connect GitHub -> Continue with GitHub**.
2. Kairo generates a signed JWT state token (bound to user & workspace, single-use replay protection) and an `S256` PKCE challenge.
3. After GitHub redirects back with `code` & `state`, `GET /api/v1/integrations/github/oauth/callback` exchanges the code, verifies `/user`, runs `initialize()` + `tools/list`, and saves the connection.

### Option B: Fine-Grained Personal Access Token Fallback

If OAuth client credentials are not configured:
1. Create a Fine-grained PAT at `https://github.com/settings/personal-access-tokens/new`.
2. Grant minimal repository-specific **read-only** permissions (Metadata, Contents, Issues, Pull Requests).
3. Paste the token into Kairo's **Connect GitHub** dialog (`POST /api/v1/integrations/github/connect`). Kairo verifies the token, performs MCP initialization & `tools/list`, and stores it Fernet-encrypted.

---

## Disconnecting

Clicking **Disconnect** calls `POST /api/v1/integrations/github/disconnect`, deleting the encrypted credential, discovered tools, activity logs, and integration record. You can also revoke tokens/apps directly at `https://github.com/settings/tokens`.

---

## Running Tests

```bash
cd backend
uv run ruff check src tests
uv run pytest -q tests/test_github_mcp.py
```

Optional live remote smoke test (requires a valid token; skipped by default):

```bash
KAIRO_GITHUB_MCP_SMOKE_TOKEN=github_pat_... uv run pytest -q tests/test_github_mcp.py -k smoke
```
