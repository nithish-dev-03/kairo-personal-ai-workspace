# Kairo API v1 Contract

This document is the implementation contract for the first backend phase. Build
the persistence and CRUD APIs first. Do not call an LLM, create embeddings, or
run background indexing yet; those belong to the AI phase after this contract is
implemented and reviewed.

## Conventions

- Base URL: `/api/v1`
- JSON timestamps are UTC ISO-8601 strings, for example `2026-11-30T10:30:00Z`.
- Resource IDs are UUID strings.
- All resource queries are scoped to the authenticated workspace.
- List endpoints return `{ "items": [...], "total": number }`.
- Validation errors use FastAPI's normal `422` response initially.
- Missing resources return `404`; successful deletes return `204`.
- Never return raw provider API keys or password hashes.

## Shared schemas

```json
{
  "ErrorResponse": {
    "detail": "Human-readable error message"
  },
  "PageInfo": {
    "items": [],
    "total": 0
  }
}
```

List query parameters:

- `limit`: integer, default `50`, maximum `100`
- `offset`: integer, default `0`

## Health

### `GET /health`

Response `200`:

```json
{
  "status": "ok",
  "service": "kairo-api",
  "version": "0.1.0"
}
```

## Authentication and current user

Authentication is intentionally simple for the first implementation. Use a
secure HTTP-only cookie or a bearer token; choose one and document it. Do not
store passwords in plain text.

### `POST /auth/register`

Request:

```json
{
  "name": "M269",
  "email": "user@example.com",
  "password": "at-least-12-characters"
}
```

Response `201`:

```json
{
  "id": "user-uuid",
  "name": "M269",
  "email": "user@example.com"
}
```

### `POST /auth/login`

Request:

```json
{
  "email": "user@example.com",
  "password": "at-least-12-characters"
}
```

Response `200`:

```json
{
  "user": {
    "id": "user-uuid",
    "name": "M269",
    "email": "user@example.com"
  }
}
```

### `POST /auth/logout`

Response: `204`.

### `GET /auth/me`

Response `200`:

```json
{
  "id": "user-uuid",
  "name": "M269",
  "email": "user@example.com",
  "role": "owner",
  "workspace_name": "Kairo Workspace",
  "workspace_slug": "kairo-workspace"
}
```

## Tasks

### `GET /tasks`

Optional filters: `status`, `priority`, `due_date`, `search`, `limit`, `offset`.

Response `200`:

```json
{
  "items": [
    {
      "id": "task-uuid",
      "title": "Prepare FastAPI schemas",
      "description": "Define request and response models.",
      "status": "in_progress",
      "priority": "high",
      "due_date": "2026-12-01",
      "due_time_label": "09:00",
      "reminder": null,
      "tags": ["backend", "learning"],
      "created_at": "2026-11-30T10:00:00Z",
      "updated_at": "2026-11-30T10:00:00Z"
    }
  ],
  "total": 1
}
```

### `POST /tasks`

Request:

```json
{
  "title": "Implement task repository",
  "description": null,
  "status": "today",
  "priority": "medium",
  "due_date": "2026-12-02",
  "due_time_label": null,
  "reminder": null,
  "tags": ["backend"]
}
```

Response `201`: one complete task object as shown above.

### `GET /tasks/{task_id}`

Response `200`: one complete task object. Missing or foreign task: `404`.

### `PATCH /tasks/{task_id}`

Request fields are all optional:

```json
{
  "status": "completed",
  "priority": "low",
  "title": "Implement task repository"
}
```

Response `200`: updated task.

### `DELETE /tasks/{task_id}`

Response: `204`.

## Memories

The first persistence phase stores memory metadata and content. It does not
generate embeddings yet.

### `GET /memories`

Optional filters: `category`, `search`, `limit`, `offset`.

Response `200`:

```json
{
  "items": [
    {
      "id": "memory-uuid",
      "category": "semantic",
      "content": "The user prefers incremental implementation.",
      "source": "conversation",
      "source_snippet": "Teach me file by file.",
      "confidence": 92,
      "importance": 85,
      "decay_curve": "persistent",
      "related_entities": [],
      "created_at": "2026-11-30T10:00:00Z",
      "updated_at": "2026-11-30T10:00:00Z"
    }
  ],
  "total": 1
}
```

### `POST /memories`

Request:

```json
{
  "category": "semantic",
  "content": "The user prefers incremental implementation.",
  "source": "conversation",
  "source_snippet": "Teach me file by file.",
  "confidence": 92,
  "importance": 85,
  "decay_curve": "persistent",
  "related_entities": []
}
```

Response `201`: complete memory record. Do not expose vector IDs or raw
embeddings until the embedding subsystem exists.

### `GET /memories/{memory_id}`

Response `200`: one memory record.

### `PATCH /memories/{memory_id}`

Request fields are optional; response is the updated memory.

### `DELETE /memories/{memory_id}`

Response: `204`.

## Conversations and messages

These endpoints persist conversations only. Generation and streaming are part
of the later AI phase.

### `GET /conversations`

Response `200`:

```json
{
  "items": [
    {
      "id": "conversation-uuid",
      "title": "FastAPI architecture",
      "preview": "Discussion about repositories and services.",
      "model": "gemini-2.5-flash",
      "pinned": false,
      "updated_at": "2026-11-30T10:00:00Z"
    }
  ],
  "total": 1
}
```

### `POST /conversations`

Request:

```json
{
  "title": "New conversation",
  "model": "gemini-2.5-flash"
}
```

Response `201`: conversation summary with an empty `messages` array.

### `GET /conversations/{conversation_id}`

Response `200`: conversation summary plus:

```json
{
  "messages": [
    {
      "id": "message-uuid",
      "role": "user",
      "content": "Explain repository pattern.",
      "timestamp": "2026-11-30T10:00:00Z"
    }
  ]
}
```

### `PATCH /conversations/{conversation_id}`

Request:

```json
{
  "title": "Repository pattern discussion",
  "pinned": true
}
```

Response `200`: updated conversation summary.

### `DELETE /conversations/{conversation_id}`

Response: `204`.

## Knowledge base metadata

Document upload and indexing are deliberately not implemented in this phase.
Persist collection and document metadata first.

### `GET /knowledge/collections`

Response `200`:

```json
{
  "items": [
    {
      "id": "collection-uuid",
      "name": "Engineering notes",
      "description": "Kairo development material.",
      "embedding_model": null,
      "document_count": 0,
      "total_vectors": 0,
      "updated_at": "2026-11-30T10:00:00Z"
    }
  ],
  "total": 1
}
```

### `POST /knowledge/collections`

Request:

```json
{
  "name": "Engineering notes",
  "description": "Kairo development material."
}
```

Response `201`: collection object.

### `GET /knowledge/documents`

Optional filter: `collection_id`.

Response `200`: paginated document metadata. No file contents are returned by
the list endpoint.

### `GET /knowledge/documents/{document_id}`

Response `200`: document metadata and processing status.

### `DELETE /knowledge/documents/{document_id}`

Response: `204`.

## Provider settings

### `GET /settings/providers/gemini`

Response `200`:

```json
{
  "id": "gemini",
  "name": "Google Gemini",
  "status": "disconnected",
  "masked_key": null,
  "selected_model": "gemini-2.5-flash",
  "last_validated_at": null,
  "error_message": null
}
```

### `PUT /settings/providers/gemini`

Request:

```json
{
  "api_key": "secret-value",
  "selected_model": "gemini-2.5-flash"
}
```

Response `200`: provider status with only a masked key. Never persist or return
the raw key in API responses or logs.

## Notifications

### `GET /notifications`

Optional filter: `unread_only=true`.

Response `200`: paginated notification records.

### `PATCH /notifications/{notification_id}/read`

Response `200`:

```json
{
  "id": "notification-uuid",
  "read": true
}
```

### `POST /notifications/read-all`

Response `204`.

## Deferred AI-phase endpoints

Implement these only after the persistence APIs are reviewed:

- `POST /chat/stream` — SSE token streaming, retrieval context, citations.
- `POST /knowledge/documents` — multipart upload and background indexing.
- `POST /memories/{memory_id}/embed` — embedding generation.
- `POST /workflows/{workflow_id}/runs` — LangGraph execution.
- `POST /mcp/servers/{server_id}/sync` — MCP discovery and tool registry.

## Required implementation layers

Each domain should follow this dependency direction:

```text
route -> service -> repository -> SQLAlchemy model -> PostgreSQL
```

- Routes translate HTTP into typed service calls.
- Services enforce business rules and transactions.
- Repositories contain database queries only.
- Models describe database tables.
- Pydantic schemas describe API input/output.

Do not put SQL queries in route functions or return SQLAlchemy models directly
from the API.

