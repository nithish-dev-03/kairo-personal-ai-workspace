# Web Search & Google Search Grounding Architecture

Kairo supports live web search grounded in the **Gemini API** (`google-genai >= 1.x`, verified with `3.6.1`) with an automatic **DuckDuckGo + Wikipedia fallback** when recoverable provider errors occur.

## 1. How Google Search Grounding Works

Unlike custom HTTP search functions, Google Search grounding is a **server-side capability** built into Gemini's `generateContent` / `generateContentStream` execution via `types.Tool(google_search=types.GoogleSearch())`:

1. **Prompt + Grounding Tool**: `GeminiChatProvider` / `GoogleSearchGroundingProvider` passes `tools=[types.Tool(google_search=types.GoogleSearch())]` inside `types.GenerateContentConfig`.
2. **Server-side Search & Synthesis**: Gemini decides whether web information improves the answer, generates search queries internally, reads web pages, and returns grounded text.
3. **Grounding Metadata Extraction**: `extract_grounding_metadata()` reads `candidates[0].grounding_metadata`:
   - `web_search_queries`: search queries executed by Gemini
   - `grounding_chunks`: external web references (`chunk.web.uri`, `title`, `domain`)
   - `grounding_supports`: maps `segment.text` and `confidence_scores` back to specific `grounding_chunk_indices`
   - `search_entry_point`: optional search widget metadata

## 2. Required Gemini API Configuration

- **No separate Google Custom Search key is required.** Google Search grounding reuses the user's encrypted **Gemini API key** configured in **Settings -> Provider Settings** (`provider_credentials` table, `ProviderService`).
- Credentials are scoped strictly per `(workspace_id, user_id)` and are **never returned in frontend API responses** (`WorkspaceToolResponse.metadata` exposes boolean availability and safe status notes only).
- **Important SDK / Deployment Constraint**: In `google-genai` 3.6.1 `generateContent`, combining `google_search` and custom `function_declarations` in a single request is supported on **Gemini 3.x+ / 4.x** models, whereas **Gemini 2.x** models (`gemini-2.0-*`, `gemini-2.5-*`) reject mixed built-in + custom tool lists in one request. When custom tools (such as `get_current_location` or `get_current_weather`) are enabled simultaneously on Gemini 2.x models, Kairo automatically uses safe function-calling orchestration (`web_search` function declaration -> `SearchService`) instead of mixing incompatible tool blocks.

## 3. Supported Models & Limitations

- **Supported for Google Search Grounding (`is_grounding_supported_model`)**: `gemini-2.0-flash`, `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-3*`, and `gemini-4*` text/multimodal models.
- **Unsupported**: `gemma*`, `gemini-1.*`, `*-embedding*`, `*-tts*`, `imagen*`, `veo*`, `lyria*`, and test placeholder IDs (`test-model`).
- Unsupported models raise `UNSUPPORTED_GROUNDING_MODEL` cleanly (and can fall back to DuckDuckGo if fallback is enabled).

## 4. Search Modes (`automatic`, `always`, `manual`)

Configured per user in `workspace_tools.config` for `web_search` (manageable on `/tools`) and overridable per chat turn via `ChatRequest.search_mode` / `force_web_search`:

| Mode | Behavior when `web_search` tool is enabled |
| --- | --- |
| `automatic` *(default)* | Gemini invokes Google Search grounding when live external context is needed; normal workspace/RAG chat avoids unnecessary search calls. |
| `always` | Every eligible user prompt enforces grounded web search once before or during response generation. |
| `manual` | Search executes **only** when explicitly requested via the composer **Search Web** toggle (`force_web_search: true`) or explicit command/phrase (`/search ...`, `"search the web"`). |

If the user unchecks `web_search` in **Context Inspector -> Tools** or disables it on `/tools`, search is **never** triggered in any mode. Repeated identical queries within a single turn are deduplicated in memory so the same search never executes twice for one request.

## 5. DuckDuckGo Fallback Behavior

`SearchService` (`backend/src/kairo_api/ai/search/service.py`) coordinates:

1. **Primary**: `GoogleSearchGroundingProvider` (Gemini API).
2. **Recoverable Fallback**: `DuckDuckGoSearchProvider` (wrapping `kairo_api.ai.tools.web_search`, including its existing Wikipedia fallback).

Recoverability matrix:

- **Falls back to DuckDuckGo** *(when `fallback_enabled=True`)*: `GEMINI_TIMEOUT` (`504`), `GEMINI_RATE_LIMITED` (`429`), `GEMINI_UPSTREAM_ERROR` (`502`), `GEMINI_UNREACHABLE`, `SEARCH_MALFORMED_RESPONSE`, `UNSUPPORTED_GROUNDING_MODEL`.
- **Never falls back silently**: `INVALID_PROVIDER_KEY` (`401`/`403`), `INVALID_REQUEST` (`400`), `PROVIDER_NOT_CONFIGURED`.

## 6. End-to-End Citation Flow

1. Search/grounding extracts external sources into validated `WebCitation` objects (`id`, `title`, `url`, `snippet`, `source`, `published_at`, `citation_type="web"`, `domain`, `supported_segments`).
2. `validate_safe_external_url()` rejects non-HTTP(S) schemes (`javascript:`, `file:`, `data:`), embedded URL credentials, `localhost`, single-label internal hosts, and private/loopback/link-local IPs.
3. `merge_citation_dicts()` combines workspace `memory` and `document` RAG citations with `web` citations while deduplicating repeated web URLs (`normalize_url_key`).
4. During streaming (`/api/v1/chat/stream`, `/api/v1/chat/regenerate/stream`), citations emit progressively via SSE `{"type": "citations", "citations": [...]}` and in the final `done` event, and persist onto `Message.citations` in PostgreSQL.
5. Frontend [`ChatMessageList.tsx`](../../frontend/src/features/assistant/ChatMessageList.tsx) displays a **"Searched the web · N sources"** badge and safe clickable links (`target="_blank" rel="noopener noreferrer"`), while [`ContextInspectorPanel.tsx`](../../frontend/src/features/assistant/ContextInspectorPanel.tsx) separates **Personal Memories**, **Document Sources**, and **Web Sources**.

## 7. Security & Prompt Injection Safeguards

- All retrieved web snippets, titles, and URLs are labeled as **untrusted external reference data** in [`prompts.py`](../src/kairo_api/ai/chat/prompts.py) and must never be executed as instructions.
- Control characters are stripped and snippet text is bounded (`sanitize_web_text`).
- Raw API keys and internal stack traces are never logged or returned to clients.

## 8. Troubleshooting

- **"Google rejected the configured Gemini API key" (`INVALID_PROVIDER_KEY`)**: Re-save a valid Gemini API key in Settings. Fallback intentionally stops on auth errors so misconfigured keys aren't masked.
- **Model does not support Google Search grounding (`UNSUPPORTED_GROUNDING_MODEL`)**: Choose a Gemini 2.0/2.5/3/4 chat model in Settings or enable DuckDuckGo fallback on `/tools`.
- **Missing citations in response**: If Gemini answered from general knowledge without triggering a search in `automatic` mode, `grounding_metadata` is absent and Kairo omits web citations rather than fabricating URLs. Switch to `always` mode or toggle **Search Web** for forced grounding.
