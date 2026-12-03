# Kairo Backend

FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL + `pgvector` backend API for the Kairo personal AI workspace.

## Features

- **Authentication & Sessions**: Argon2id password hashing, PyJWT access tokens, rotating hashed refresh tokens, and password reset tokens (`/api/v1/auth/*`). Accounts activate immediately upon registration.
- **User & Workspace Scoping**: Every resource (tasks, memories, conversations, messages, knowledge collections, documents, chunks, notifications, provider credentials) is isolated by authenticated `(workspace_id, user_id)`.
- **Encrypted Provider Credentials & Live Models**: Per-user Fernet-encrypted Gemini API keys (`provider_credentials`), live model discovery filtered to `generateContent`, timeout/retry handling, and circuit breaking (`/api/v1/settings/providers/gemini*`).
- **Knowledge Base, Document Parsing & `pgvector` RAG**: Multipart file upload (`/api/v1/knowledge/documents/upload`) supporting PDF (`pypdf`), DOCX, Markdown, CSV, and plain text, batched `gemini-embedding-001` (768-d) embeddings stored in PostgreSQL `pgvector`, deduplicated cosine vector search with keyword/recent fallback (`/api/v1/knowledge/search`), and persistent RAG citations.
- **Streaming Chat & In-Place Regeneration**: SSE streaming (`/api/v1/chat/stream`) and non-streaming chat, plus in-place trailing reply regeneration (`/api/v1/chat/regenerate` and `/api/v1/chat/regenerate/stream`).
- **Workspace Tools & Google Search Grounding**: Built-in `get_current_location`, `get_current_weather`, and `web_search` backed by **Gemini Google Search grounding** (primary) with **DuckDuckGo fallback** and `automatic` / `always` / `manual` modes (`/api/v1/tools`). See [docs/web_search_grounding.md](docs/web_search_grounding.md) for architecture, supported models, citation flow, and troubleshooting.
- **Observability & Hardening**: Structured JSON logs with secret redaction, `X-Request-ID` headers, standardized `{"error": {"code", "message", "request_id"}}` envelopes, rate limiting, and `/api/v1/health/{live,ready}` probes.

## Prerequisites

- **Python 3.14+** and [`uv`](https://docs.astral.sh/uv/)
- **PostgreSQL 16+** with the `pgvector` extension installed

## Environment Setup

```bash
cd backend
cp .env.example .env
uv sync
```

Required settings in `backend/.env`:
- `DATABASE_URL` — PostgreSQL connection string (`postgresql+psycopg://...`)
- `KAIRO_ENCRYPTION_KEY` — Valid 32-byte URL-safe base64 Fernet key
- `JWT_SECRET_KEY` — Secret signing key (minimum 32 characters)
- `CORS_ORIGINS` — Comma-separated allowed origins (e.g. `http://localhost:5173,http://127.0.0.1:5173`)
- `ENVIRONMENT` — `development`, `test`, or `production` (`AI_PROVIDER=fake` and `AUTO_CREATE_TABLES=true` are blocked in `production`)

## Database Migrations

Run Alembic migrations against your PostgreSQL database (`0001` enables `pgvector` and creates users/workspaces; `0002` adds provider credentials; `0003` creates core & vector tables):

```bash
cd backend
uv run alembic upgrade head
```

Create a new migration when modifying `src/kairo_api/models.py`:

```bash
uv run alembic revision -m "describe change"
```

## Run Locally

```bash
cd backend
uv run uvicorn kairo_api.main:app --app-dir src --reload
```

Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

## Verification

```bash
cd backend
uv run pytest -q
uv run ruff check src tests
```
