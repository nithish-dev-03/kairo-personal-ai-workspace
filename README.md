# Kairo — Personal AI Workspace

**Kairo** is a full-stack personal AI workspace built with **FastAPI**, **React + TypeScript**, **PostgreSQL + `pgvector`**, and **Google Gemini**. It provides a multi-view workspace for document-grounded RAG chat, semantic memory, task management, per-section model selection, and encrypted per-user Gemini API key management.

---

## Core Capabilities

- **AI Assistant & Streaming Chat**: Server-Sent Events (SSE) token streaming, conversation history, RAG source citations, and in-place response regeneration (`/api/v1/chat/regenerate` and `/regenerate/stream`).
- **Knowledge Base & `pgvector` RAG**: Collection management, multipart document uploads (`.pdf`, `.docx`, `.md`, `.csv`, `.txt`), paste-text ingestion, batched `gemini-embedding-001` (768-d) embeddings stored in PostgreSQL `pgvector`, cosine similarity search with keyword fallback, and document/chunk inspection.
- **Per-Section Gemini Model Selection**: Independent Gemini model selection saved per workspace section (`assistant`, `voice`, `dashboard`, `knowledge`, `workflows`) alongside live `generateContent` model discovery.
- **Workspace Modules**: Dashboard, Memory Vault, Tasks, Voice, Workflows, Analytics, Integrations, Notifications, Onboarding, and Settings.
- **Authentication & Isolation**: Direct account registration/sign-in with Argon2id password hashing, short-lived JWT access tokens, rotating hashed refresh tokens, and strict `(workspace_id, user_id)` scoping across every resource.

---

## Architecture

- **`backend/`** — Python 3.14 + FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL (`pgvector`) + Argon2id + PyJWT + Fernet-encrypted Gemini API integration (`google-genai`, `pypdf`).
- **`frontend/`** — React 19 + TypeScript + Vite + Zustand + React Router v7 + Tailwind CSS + Radix UI + Vitest.
- **`docker-compose.yml`** — Full container stack (`pgvector/pgvector:pg16`, FastAPI backend with Alembic startup migrations, Nginx-served React frontend proxying `/api/`).

---

## Quick Start with Docker

1. Copy the root environment template and populate generated secrets:

```bash
cp .env.example .env
```

Generate secrets for `.env`:

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

2. Build and start PostgreSQL (`pgvector`), the FastAPI backend, and the Nginx frontend:

```bash
docker compose up --build
```

3. Open `http://localhost:5173` (or verify backend readiness at `http://localhost:8000/api/v1/health/ready`).

---

## Local Development (Without Docker)

- **Backend** setup, PostgreSQL + `pgvector` migrations, and tests: see [backend/README.md](./backend/README.md)
- **Frontend** setup, environment config, and verification: see [frontend/README.md](./frontend/README.md)

---

## Security Highlights

- Passwords hashed with **Argon2id**; short-lived JWT access tokens (`15m` default) paired with hashed rotating refresh tokens.
- User-supplied Gemini API keys encrypted at rest with **Fernet** (`KAIRO_ENCRYPTION_KEY`) and returned to the browser in masked form only.
- Strict ownership and `(workspace_id, user_id)` isolation across tasks, memories, conversations, messages, knowledge collections, documents, chunks, and notifications.
- Structured JSON logging with request correlation IDs (`X-Request-ID`) and automatic redaction of API keys and bearer tokens.
