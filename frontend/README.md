# Kairo Frontend

React 19 + TypeScript + Vite web application connected to the Kairo FastAPI backend.

## Features & Architecture

- **Workspace Pages (`src/features/`)**:
  - `assistant/` — Streaming Gemini chat UI with RAG source citations and in-place response regeneration.
  - `knowledge-base/` — Collection management, drag-and-drop / file picker uploads (PDF, DOCX, Markdown, CSV, TXT), paste-text ingestion, `pgvector` RAG search bar, status filters, and chunk inspection.
  - `memory/`, `tasks/`, `voice/`, `workflows/`, `dashboard/`, `analytics/`, `integrations/`, `notifications/`, `onboarding/`, `settings/`, `auth/`.
- **`src/services/apiClient.ts`**: Shared HTTP, `FormData`, and SSE client with `Authorization: Bearer` injection, `X-Request-ID` correlation, request cancellation/`AbortController` timeouts, normalized `ApiError` parsing, and single-flight 401 token refresh + retry.
- **`src/services/*.ts`**: Typed API clients for auth, users, Gemini provider settings/models, tasks, memories, knowledge collections/documents/search, conversations/chat/regeneration streaming, and notifications.
- **`src/store/`**:
  - `useAuthStore.ts`: In-memory access token, session-scoped refresh token, startup hydration (`initializeAuth`), and direct login/register/logout/reset actions.
  - `useWorkspaceStore.ts`: Authenticated workspace bootstrap (`bootstrapWorkspace`), live Gemini provider & model management, per-section model selection persisted in `localStorage` (`kairo.section_models` across `assistant`, `voice`, `dashboard`, `knowledge`, `workflows`), and CRUD actions for tasks, memories, knowledge, and notifications.
  - `useAssistantStore.ts`: Persisted conversations, SSE streaming responses, in-place message regeneration, citations, and abort support.
- **`src/routes/AppRouter.tsx`**: `<ProtectedRoute>` and `<PublicOnlyRoute>` guards routing authenticated users into the workspace and unauthenticated users to `/login`.

## Environment Configuration

Copy `.env.example` to `.env` if pointing to a custom backend URL (defaults to `http://127.0.0.1:8000/api/v1` in development and `/api/v1` inside Docker Nginx):

```bash
cd frontend
cp .env.example .env
```

## Development & Verification

```bash
cd frontend
npm install
npm run dev
```

Available checks:

- `npm run typecheck` — Strict TypeScript checking (`tsc --noEmit`)
- `npm run lint` — ESLint checks across TypeScript/React
- `npm run test` — Vitest + React Testing Library test suite
- `npm run build` — Production TypeScript + Vite bundle (`dist/`)
