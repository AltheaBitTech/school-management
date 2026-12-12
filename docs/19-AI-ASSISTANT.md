# 19 — AI Assistant (role-aware chat with RAG)

## Purpose

An in-app assistant that answers questions from:

- **Knowledge**: published notices, policy and handbook PDFs uploaded by administrators, and CampusOps product help.
- **Live records**: read-only lookups of the user's own data. Where the role allows, it also looks up organization data, such as leave requests awaiting a decision or today's visitors.

It never changes data. For actions, it points the user to the right screen.

Everything the assistant sees is limited to what the user's **active role** may open in the app.

## Architecture

```
Web (AssistantLauncher → AssistantDrawer)
  │  POST /assistant/conversations/:id/messages   (SSE stream)
  ▼
AssistantController ── JwtAuthGuard, PermissionsGuard (assistant.use), AssistantFeatureGuard
  ▼
AssistantChatService ── manual tool loop on the Claude Messages API (streaming)
  │   tools filtered by effective permissions of the active role
  ├── AssistantToolsService ── existing domain services (StaffSelf, Leave, Complaints, Notices, Visitors, StudentSelf, ParentSelf)
  └── search_knowledge → KnowledgeRetrievalService ── pgvector search + visibility re-check
                                     ▲
KnowledgeIndexerService ── Voyage AI embeddings ── notices, KnowledgeDocument PDFs, product help
  ▲ GET /cron/assistant-reindex (CronSecretGuard) and on document upload / reindex
```

- **Model**: `ASSISTANT_MODEL`, default `claude-opus-5-5`, with adaptive thinking and `output_config.effort = ASSISTANT_EFFORT` (default `medium`).
  - Server-side refusal fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`).
  - Prompt caching on the stable system prompt and tool list. Per-user context (organization, role, terminology, date) goes in a second system block after the cache breakpoint.
- **Loop**: the loop is our own code, not the SDK tool runner. Every tool call is permission-checked and input-validated, and each turn is capped at `ASSISTANT_MAX_TOOL_ITERATIONS` rounds. When the cap is reached, one final call runs with `tool_choice: none`.
- **History**: each turn stores the user message and the exact Claude message sequence it produced (`AssistantMessage.content`). History is replayed unchanged and never truncated, so a conversation is limited to 40 user turns.
- **Embeddings**: Voyage AI `voyage-3.5`, 1024 dimensions, stored in Postgres with the `vector` extension (HNSW, cosine).

## Security model

| Layer | Rule |
|---|---|
| Feature | `FEATURE_ASSISTANT_ENABLED` must be `true` (`AssistantFeatureGuard`). It is off by default. |
| Permission | All chat routes require `assistant.use`. Knowledge admin requires `assistant.knowledge.view` / `.manage`. |
| Tools | Claude is only offered the tools whose `requiredPermissions` the active role holds. `execute()` re-checks the permissions and validates input (unknown fields such as `organizationId` are rejected). |
| Tenancy | `organizationId` and the user always come from `AuthenticatedUser`. Tools call existing services, which already apply org and self scoping (e.g. complaint read scope). |
| Retrieval (SQL) | Rows must belong to the user's organization (or be global help), have no `requiredPermission` or one the role holds, and have an empty `audienceRoleCodes` or one that includes the active role code. |
| Retrieval (re-check) | Notice hits go through `NoticesService.filterVisiblePublishedNoticeIds` (staff, department, student and parent audiences). Knowledge-document hits must not be archived. |
| Conversations | A conversation is readable only by its owner in its organization; anyone else gets a 404. It is bound to the role it was started under, and a role switch returns `409 ASSISTANT_ROLE_CHANGED`. |
| Prompt injection | Retrieved text is wrapped in `<source>` tags and treated as data by the system prompt. All tools are read-only and run as the user, which limits the damage injected text could do. |
| Output | Tool results pass through `sanitizeForModel`, which drops IDs, UUID values, tokens and hashes. |

## Data handling

- **Sent to Voyage** (only to compute vectors; nothing is stored for us):
  - chunks of published notices, of uploaded knowledge PDFs, and of product help;
  - each search query.
- **Never embedded**: operational records (leave, attendance, fees, complaints, people, visitors). These are read live by tools and sent only to Claude.
- **Stored in our Postgres**:
  - `KnowledgeSource` and `KnowledgeChunk` (text + vector);
  - `KnowledgeDocument`;
  - `AssistantConversation` and `AssistantMessage`, including token usage per turn.

## Indexing

- **Product help**: `src/assistant/help/product-help.content.ts`. Global; each page names the permission needed to see it.
- **Notices**: only PUBLISHED notices are indexed. The cron indexes new or edited ones (25 per run) and removes ones that were unpublished or deleted.
- **Knowledge documents**: PDF only, with text extracted by `pdf-parse`. Scanned PDFs without a text layer fail with a clear message.
  - Indexed immediately on upload and on `reindex`. The cron retries PENDING documents.
  - Archiving removes the document's chunks in the same transaction.
- Chunks are about 800 tokens with a 100-token overlap. A source is re-embedded only when its content hash changes, and each source is replaced atomically.

Schedule `GET /api/v1/cron/assistant-reindex` (with `Authorization: Bearer $CRON_SECRET`) the same way as `publish-scheduled-notices`, for example every 15 minutes. Until it runs, a newly published notice is not searchable.

## API

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/assistant/conversations` | `assistant.use` | Own conversations, paginated. Each has `isCurrentRole`. |
| POST | `/assistant/conversations` | `assistant.use` | Bound to the active role. Returns `{ data }`. |
| GET | `/assistant/conversations/:id/messages` | `assistant.use` | `{ data: messages, conversation }` |
| POST | `/assistant/conversations/:id/archive` | `assistant.use` | 204 |
| POST | `/assistant/conversations/:id/messages` | `assistant.use` | Body `{ message }` (max 4000 characters). Responds with `text/event-stream`. Throttled to 20 per minute. |
| GET | `/assistant/knowledge-documents` | `assistant.knowledge.view` | |
| POST | `/assistant/knowledge-documents` | `assistant.knowledge.manage` | `{ fileId, title, audienceRoleCodes[] }`. The file must be a PDF in the organization. |
| POST | `/assistant/knowledge-documents/:id/reindex` | `assistant.knowledge.manage` | |
| POST | `/assistant/knowledge-documents/:id/archive` | `assistant.knowledge.manage` | 204 |
| GET | `/cron/assistant-reindex` | cron secret | No-op when the feature is off. |

**SSE events**:

- `text_delta {text}`
- `tool_status {label}`
- `sources {sources: [{type, title, href}]}`
- `done {messageId, text, conversationTitle}`: `text` is the final answer and replaces the streamed text.
- `error {code, message}`: nothing was saved, and the client may retry.

**Errors returned before streaming starts** (normal JSON):

- 404 `ASSISTANT_CONVERSATION_NOT_FOUND`
- 409 `ASSISTANT_ROLE_CHANGED`, `ASSISTANT_CONVERSATION_FULL`
- 403 `FEATURE_DISABLED`

## Tools (v1)

| Tool | Requires |
|---|---|
| `search_knowledge` | `assistant.use` |
| `get_my_leave_balances`, `list_my_leave_requests` | `staff.self.leave.view` |
| `get_my_attendance` | `staff.self.attendance.view` and the attendance feature flag |
| `list_leave_requests` | `leave.view` |
| `list_complaints` | `complaint.view` (scope from `ComplaintsService.resolveReadScope`) |
| `list_notices` | `notice.view` |
| `get_my_student_profile` | `student.self.view` |
| `get_my_fees` | `student.self.fee.view` |
| `list_my_children` | `parent.portal.view` |
| `list_visitors` | `visitor.view` |
| `list_events` | `event.view` (today through the next 30 days by default) |

Parents currently have no fee permission, so the assistant offers them no fee tool.

To add a tool:

1. Declare it in `AssistantToolsService.buildTools()` with its permissions, input parser and an existing service call.
2. Add a unit test that the tool is hidden from roles without those permissions.

## Configuration

| Variable | Default | |
|---|---|---|
| `FEATURE_ASSISTANT_ENABLED` | `false` | |
| `ANTHROPIC_API_KEY` | — | Required when the feature is enabled. Locally, the SDK can also use an `ant auth login` profile. |
| `VOYAGE_API_KEY` | — | Required when the feature is enabled. |
| `ASSISTANT_MODEL` | `claude-opus-5-5` | |
| `ASSISTANT_EFFORT` | `medium` | `low`–`max` |
| `ASSISTANT_MAX_TOOL_ITERATIONS` | `6` | 1–12 |

| `ASSISTANT_LLM_PROVIDER` | `anthropic` | `anthropic` or `ollama` (local testing only) |
| `ASSISTANT_EMBEDDING_PROVIDER` | `voyage` | `voyage` or `ollama` (local testing only) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | |
| `OLLAMA_CHAT_MODEL` | `qwen3:8b` | Must support tool calling |
| `OLLAMA_EMBEDDING_MODEL` | `mxbai-embed-large` | Must output 1024 dimensions |

The Anthropic key is only required when the chat provider is `anthropic`, and the Voyage key only when the embedding provider is `voyage`.

**Database**: the `vector` extension is required.

- Docker: `pgvector/pgvector:pg16`.
- Homebrew Postgres: `brew install pgvector`.
- Supabase: available by default.

**Vercel**: `api/index.ts` has `maxDuration: 120` for streamed turns.

## Testing

- **Unit**: tool filtering and permission re-check, input validation, sanitizer, chunker, SSE format, and the chat loop with a mocked Claude client (tool round trip, cap, refusal, API errors, role binding).
- **Integration** (`RUN_DB_TESTS=true`, needs pgvector): `src/assistant/assistant.integration.spec.ts` covers tenant isolation of chunks and conversations, notice audience re-check, document audience and archive, and permission-gated product help. It uses deterministic fake embeddings, with no network calls.
- **Web**: SSE parser, `apiStream` refresh and retry, and launcher visibility and drawer states.

## Local testing with Ollama

To try the assistant locally without API keys, both the chat model and the embeddings can run on [Ollama](https://ollama.com). This is for development only: a deployed API cannot reach a model on your machine, and small local models choose tools and follow source instructions less reliably than Claude.

1. Install Ollama, then pull the two models:
   ```bash
   ollama pull qwen3:8b
   ollama pull mxbai-embed-large
   ```
2. In `apps/api/.env`:
   ```
   FEATURE_ASSISTANT_ENABLED=true
   ASSISTANT_LLM_PROVIDER=ollama
   ASSISTANT_EMBEDDING_PROVIDER=ollama
   ```
3. Start the API and run the reindex once:
   ```bash
   curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3001/api/v1/cron/assistant-reindex
   ```

How it works:

- `AssistantChatService` talks to an `AssistantLlmProvider` (`src/assistant/llm/`): `AnthropicLlmProvider` in production, `OllamaLlmProvider` for local runs (`POST /api/chat`, streamed NDJSON, context set to 16k tokens).
- History is stored in the Claude content-block format either way. The Ollama provider converts it on each call: thinking blocks are dropped, and tool calls get generated ids. A conversation can move between providers.
- Ollama has no `tool_choice`, so on the capped final round no tools are offered.
- The embedding model id is part of each source's content hash. After switching embedding providers, the next reindex re-embeds every source, so vectors from different models are never compared. Search results are poor until that reindex has run.
- If Ollama is down or the model is missing, the chat shows the normal "could not answer" error and the API log names the cause.

