<div align="center">

# Kairo — Personal AI Workspace

**A full-stack, multi-modal personal AI workspace powered by FastAPI, React + TypeScript, PostgreSQL (`pgvector`), Google Gemini, and GitHub MCP.**

[![FastAPI](https://img.shields.io/badge/FastAPI-0.165%2B-009688?style=flat-square&logo=fastapi&logoColor=white)](./backend/pyproject.toml)
[![Python](https://img.shields.io/badge/Python-3.14%2B-3776AB?style=flat-square&logo=python&logoColor=white)](./backend/pyproject.toml)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](./frontend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](./frontend/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)](./docker-compose.yml)
[![Google Gemini](https://img.shields.io/badge/Google-Gemini_SDK-8B5CF6?style=flat-square&logo=google&logoColor=white)](./backend/README.md)

*Document-grounded RAG · Semantic Memory Vault · Google Search Grounding · Official GitHub MCP · Visual AI Workflows · Live Voice STT/TTS*

</div>

---

## Table of Contents

- [Why Kairo?](#why-kairo)
- [Core Features](#core-features)
- [Architecture Overview](#architecture-overview)
- [Quick Start with Docker (Recommended)](#quick-start-with-docker-recommended)
- [Local Development Setup (Without Docker)](#local-development-setup-without-docker)
- [Using Kairo in 2 Minutes](#using-kairo-in-2-minutes)
- [Built-in Tools & Workspace Routes](#built-in-tools--workspace-routes)
- [Environment Configuration](#environment-configuration)
- [Security & Multi-Tenant Isolation](#security--multi-tenant-isolation)
- [Testing & Quality Checks](#testing--quality-checks)
- [Additional Documentation](#additional-documentation)

---

## Why Kairo?

Most AI chat interfaces lose context across sessions, hide how sources are retrieved, or lack direct integration with your personal knowledge base and developer tools. **Kairo** brings everything into one unified dark-glass workspace:

- **Your own Gemini API key**, encrypted with Fernet at rest and scoped strictly to your account.
- **Persistent long-term memory** and **`pgvector` document RAG** that cite exact chunks and confidence scores.
- **Real-time web & developer tool access** via built-in Google Search grounding, utility tools, and **GitHub's official remote MCP server** with read-only defaults and explicit write confirmations.

---

## Core Features

### 1. Multimodal AI Assistant (`/assistant`)
- **Real-time SSE Streaming**: Token-by-token responses with graceful cancellation, inline tool execution badges, and source citation chips.
- **Clipboard Image Paste (`Ctrl+V`) & Uploads**: Paste screenshots or attach images directly into the chat composer for multimodal Gemini vision understanding.
- **Full Message Lifecycle**: Edit user prompts with **Save** or **Save & Resend**, regenerate trailing responses in place, copy replies cleanly with preserved line breaks, give feedback, fork threads, and switch models per section.

### 2. Google Search Grounding + Built-in Tools (`/tools`)
- **Primary Google Search Grounding**: Uses the official `google-genai` SDK grounding capability with clickable external source citations and configurable search modes (`automatic`, `always`, `manual`).
- **Automatic DuckDuckGo Fallback**: Seamlessly falls back on recoverable provider errors (while keeping auth/permission errors transparent).
- **Ready-to-Use Workspace Tools**:
  - `web_search` — Google Search grounding with DuckDuckGo fallback.
  - `get_current_datetime` — Live local date, time, weekday, UTC offset, and timestamp (with IANA timezone + `12h`/`24h` support).
  - `get_current_location` — Browser GPS (when synced) or IP-based geolocation & timezone detection.
  - `get_current_weather` — Live temperature, conditions, humidity, wind, and daily range.

### 3. Official GitHub MCP Integration (`/integrations` & `/integrations/github`)
- **Streamable HTTP Transport**: Connects directly to GitHub's official remote MCP server (`https://api.githubcopilot.com/mcp/`) via the official Python `mcp` SDK.
- **Dual Auth Flow**: Supports **GitHub OAuth (PKCE)** when configured, or a **Fine-grained Personal Access Token (PAT)** with token rotation (**Change Token**) and clean **Disconnect**.
- **Zero-Trust Safety Defaults**: Read-only enforcement (`X-MCP-Readonly: true`) is enabled by default; write/admin tools stay disabled until explicitly opted in and require single-use user confirmation inside chat before executing.

### 4. Knowledge Base & `pgvector` RAG (`/knowledge`)
- **Multi-Format Ingestion**: Upload `.pdf` (`pypdf`), `.docx`, `.md`, `.csv`, or `.txt` files—or paste text directly—with configurable chunk size, overlap, and splitting strategies (`sliding`, `sentence`, `paragraph`).
- **Hybrid Semantic Retrieval**: Batched `gemini-embedding-001` (768-d) embeddings stored in PostgreSQL `pgvector`, cosine similarity search with keyword fallback, and interactive chunk inspection.

### 5. Scoped Semantic Memory & Synapse Graph (`/memory`)
- **Autonomous & Manual Memory Vault**: Extract semantic, episodic, procedural, preference, and working memories from conversations or add them directly.
- **Vector Search, Synapse Explorer & Consolidation**: Inspect 768-d embeddings, visualize concept relationships, run AI memory consolidation (deduplicate, promote working memory, prune decayed items), and configure default decay curves (`persistent`, `logarithmic`, `exponential`).

### 6. Visual AI Workflows (`/workflows`)
- **Interactive React Flow Canvas**: Design, save, enable/disable, and execute multi-step pipelines linking **Memory**, **Knowledge**, **Tool**, **Agent**, **Approval**, and **Output** nodes.
- **Human-in-the-Loop Approvals & Rich Output**: Pause at Approval gates for user sign-off, inspect node-by-node execution logs, and review formatted Markdown outputs with citations.

### 7. Overview, Tasks, Voice, Analytics & Live Customization
- **Command Center Overview (`/dashboard`)**: Live KPI cards, Workspace Stack readiness (`Gemini`, `Tools`, `GitHub MCP`, `Workflows`), clickable recent conversation activity bars, inline **Quick Add Task**, and a quick AI prompt launcher.
- **Tasks (`/tasks`)**: List, Kanban board, and monthly Calendar views with priority filters and completion tracking.
- **Voice (`/voice`)**: Live microphone speech transcription + Gemini Text-to-Speech (TTS) with searchable prebuilt voices and audio preview.
- **Settings (`/settings`)**: Per-section model overrides (`assistant`, `voice`, `transcribe`, `tts`, `dashboard`, `knowledge`, `workflows`), persistent preferences, security controls, and **live theme color presets & custom color pickers**.

---

## Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                   React 19 + TypeScript + Vite Frontend                 │
│  Zustand Stores · Tailwind Glass UI · React Flow · Radix UI · SSE Chat  │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ REST + SSE (/api/v1/*)
┌───────────────────────────────▼─────────────────────────────────────────┐
│                     FastAPI Backend (Python 3.14+)                      │
│  JWT + Argon2id Auth · Fernet Secret Vault · Tool & Chat Orchestrator   │
├──────────────────────┬──────────────────────────┬───────────────────────┤
│  PostgreSQL 16       │  Google Gemini SDK       │  GitHub Remote MCP    │
│  + pgvector (768-d)  │  Chat · Search · TTS     │  Streamable HTTP      │
└──────────────────────┴──────────────────────────┴───────────────────────┘
```

| Directory / File | Purpose |
| --- | --- |
| [`backend/`](./backend) | FastAPI API, SQLAlchemy 2 models, 8 Alembic migrations, `pgvector` RAG, Gemini SDK provider, search providers, and GitHub MCP client. |
| [`frontend/`](./frontend) | React 19 SPA with Vite, Zustand state management, Vitest test suite, and Nginx production container. |
| [`docker-compose.yml`](./docker-compose.yml) | Full local container stack: `pgvector/pgvector:pg16`, backend (runs `alembic upgrade head`), and Nginx frontend on port `5173`. |
| [`docs/`](./docs) | Production deployment guide covering CI, Neon migrations, Render API, and Cloudflare Pages. |

---

## Quick Start with Docker (Recommended)

Run the entire stack (`PostgreSQL + pgvector`, `FastAPI backend`, and `React frontend`) in three steps:

### 1. Create the root `.env` file

```bash
cp .env.example .env
```

### 2. Generate secure encryption and JWT secrets

```bash
python -c "from cryptography.fernet import Fernet; print('KAIRO_ENCRYPTION_KEY=' + Fernet.generate_key().decode())"
python -c "import secrets; print('JWT_SECRET_KEY=' + secrets.token_urlsafe(48))"
```

Update `POSTGRES_PASSWORD`, `KAIRO_ENCRYPTION_KEY`, and `JWT_SECRET_KEY` inside `.env`.

### 3. Build and start all services

```bash
docker compose up --build
```

Once healthy:
- **Web App**: `http://localhost:5173`
- **API Docs (Swagger UI)**: `http://localhost:8000/docs`
- **Readiness Probe**: `http://localhost:8000/api/v1/health/ready`

---

## Local Development Setup (Without Docker)

### Prerequisites
- **Python 3.14+** and [`uv`](https://docs.astral.sh/uv/)
- **Node.js 20+** and `npm`
- **PostgreSQL 16+** with the **`pgvector`** extension installed

### 1. Start Backend

```bash
cd backend
cp .env.example .env
# Edit backend/.env with your PostgreSQL DATABASE_URL, KAIRO_ENCRYPTION_KEY, and JWT_SECRET_KEY

uv sync
uv run alembic upgrade head
uv run uvicorn kairo_api.main:app --app-dir src --reload
```

Backend API runs at `http://127.0.0.1:8000` (OpenAPI docs at `http://127.0.0.1:8000/docs`).

### 2. Start Frontend

In a second terminal:

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`.

---

## Using Kairo in 2 Minutes

1. **Create Your Account**: Open `http://localhost:5173/login`, switch to **Register**, and create your workspace account (activates immediately).
2. **Add Your Gemini API Key**: Go to **Settings → AI Providers** (`/settings?tab=providers`), click **Add API Key**, paste your Google AI Studio key, and Kairo will validate it and discover your available Gemini models automatically.
3. **Upload Knowledge Documents**: Visit **Knowledge Base** (`/knowledge`), create a collection, and drag & drop PDFs, DOCX, or Markdown files to index 768-d `pgvector` embeddings.
4. **Enable Tools & GitHub MCP**:
   - Visit **AI Tools** (`/tools`) to test or configure `web_search`, `get_current_datetime`, `get_current_location`, and `get_current_weather`.
   - Visit **Integrations** (`/integrations`) → **Connect GitHub** (OAuth PKCE or Fine-grained PAT) and manage tool permissions at `/integrations/github`.
5. **Start Chatting or Automate Workflows**:
   - Open **AI Assistant** (`/assistant`) to ask questions grounded in your documents, memories, live web search, pasted screenshots (`Ctrl+V`), or GitHub MCP tools.
   - Open **Workflows** (`/workflows`) to build and run visual multi-step AI pipelines.
   - Customize your colors and compact density anytime under **Settings → Appearance** (`/settings?tab=appearance`).

---

## Built-in Tools & Workspace Routes

### Workspace Navigation

| Route | Module | What You Can Do |
| --- | --- | --- |
| `/dashboard` | **Overview** | Live KPIs, Workspace Stack health, recent thread metrics, quick task add, quick AI prompt |
| `/assistant` | **AI Assistant** | Streaming multimodal chat, image paste (`Ctrl+V`), RAG & web citations, tool inspector |
| `/memory` | **Memory Vault** | Scoped semantic memories, vector search, Synapse relationship graph, AI consolidation |
| `/knowledge` | **Knowledge Base** | Collections, multi-format uploads, chunk strategy tuning, `pgvector` search |
| `/tasks` | **Tasks** | List, Kanban, and Calendar task planner with priority levels and due times |
| `/workflows` | **Workflows** | Visual React Flow node graph, workflow runs, and approval gates |
| `/tools` | **AI Tools** | Enable/disable built-in tools, configure search modes, run live tool tests |
| `/integrations` | **Integrations** | Built-in status overview + GitHub Remote MCP connection & token rotation |
| `/integrations/github` | **GitHub MCP** | Discovered MCP tools, read/write policy controls, verification, activity logs |
| `/voice` | **Voice** | Speech-to-text transcription and live Gemini TTS voice synthesis |
| `/analytics` | **Analytics** | Token usage breakdown by model, memory distribution, knowledge vector stats |
| `/settings` | **Settings** | Profile, Gemini key, per-section models, TTS voice, memory decay, theme colors |

---

## Environment Configuration

### Root `.env` (Docker Compose)

| Variable | Description |
| --- | --- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | PostgreSQL credentials for the `pgvector` container |
| `KAIRO_ENCRYPTION_KEY` | URL-safe 32-byte base64 Fernet key for encrypting stored API & MCP tokens |
| `JWT_SECRET_KEY` | Signing secret for access & refresh JWTs (minimum 32 characters) |
| `CORS_ORIGINS` | Allowed frontend origins (e.g. `http://localhost:5173,http://127.0.0.1:5173`) |

### Optional GitHub OAuth Variables (`backend/.env`)

| Variable | Default / Notes |
| --- | --- |
| `GITHUB_MCP_ENDPOINT` | `https://api.githubcopilot.com/mcp/` |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | Optional. Enables **Continue with GitHub (PKCE)** alongside Fine-grained PAT fallback |
| `GITHUB_OAUTH_REDIRECT_URI` | `http://localhost:5173/integrations/github` |

---

## Security & Multi-Tenant Isolation

- **Password & Token Security**: Argon2id password hashing, short-lived JWT access tokens (`15m` default), and rotating hashed refresh tokens.
- **Encrypted Secrets Vault**: Gemini API keys and GitHub MCP tokens are encrypted at rest with Fernet (`KAIRO_ENCRYPTION_KEY`), masked in responses, never placed in browser storage, and scrubbed from logs/errors.
- **Strict `(workspace_id, user_id)` Scoping**: Every database query for conversations, messages, memories, collections, documents, chunks, tasks, workflows, tools, integrations, and notifications enforces authenticated user & workspace ownership.
- **Safe External Execution**: SSRF/URL validation on external search links, endpoint allowlisting for GitHub MCP, read-only enforcement by default, and single-use user confirmation tokens for external write actions.

---

## Testing & Quality Checks

### Backend (`backend/`)

```bash
cd backend
uv run ruff check src tests
uv run pytest -q
```

### Frontend (`frontend/`)

```bash
cd frontend
npm run typecheck
npm run lint
npm run test
npm run build
```

---

## Additional Documentation

- [Backend Guide](./backend/README.md)
- [Frontend Guide](./frontend/README.md)
- [Google Search Grounding Architecture](./backend/docs/web_search_grounding.md)
- [GitHub MCP Integration Guide](./backend/docs/github_mcp_integration.md)
- [Production Deployment Guide](./docs/deployment.md)
