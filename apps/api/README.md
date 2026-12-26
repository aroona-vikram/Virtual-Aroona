# Virtual Aroona — Backend

NestJS API service providing the RAG pipeline, knowledge management, admin workspace, session analytics, and all persistence for the Virtual Aroona portfolio agent.

---

## Table of Contents

- [Responsibilities](#responsibilities)
- [Architecture and module map](#architecture-and-module-map)
- [RAG pipeline deep dive](#rag-pipeline-deep-dive)
- [Embedding service](#embedding-service)
- [Admin module](#admin-module)
- [Session analytics](#session-analytics)
- [Database layer](#database-layer)
- [Authentication and security](#authentication-and-security)
- [Environment variables](#environment-variables)
- [API reference](#api-reference)
- [Local development](#local-development)
- [Project conventions](#project-conventions)

---

## Responsibilities

The backend is the authoritative service for everything that needs to persist or be secured:

- **RAG pipeline** — query embedding, pgvector retrieval, multi-signal chunk ranking, LLM answer generation.
- **Knowledge base** — CRUD and file-upload ingestion for the `knowledge_chunks` table.
- **Conversation logging** — asynchronous persistence of text chat turns with source and similarity metadata.
- **Voice turn logging** — accepts turn analytics posted server-to-server by the voice service.
- **Handoff management** — stores, tracks, and surfaces requests for human follow-up.
- **Session analytics** — background LLM analysis of completed sessions producing structured intent, topic, sentiment, and outcome data.
- **Admin authentication** — session-based password guard protecting all management APIs.
- **Settings store** — runtime-editable system prompts and configuration persisted in PostgreSQL.
- **Health checks** — service liveness and readiness signals.

The voice service and frontend both call this backend for their answer-generation needs, so the same knowledge base and RAG logic is shared across all interaction channels.

---

## Architecture and module map

```
AppModule
├── ConfigModule          (global, loads .env)
├── SharedModule          (exported to all feature modules)
│   ├── DbService         connection pool + idempotent schema init
│   ├── EmbeddingService  bge-small-en-v1.5 via @huggingface/transformers
│   ├── SessionAnalyticsService     LLM-based session analysis
│   └── SessionAnalyticsSchedulerService  background cron-style processor
├── ChatModule
│   ├── ChatController    POST /chat
│   └── ChatService       RAG pipeline orchestration
├── HandoffModule
│   └── HandoffController POST /handoff
└── AdminModule
    ├── AdminAuthController          POST /admin/login, /admin/logout
    ├── AdminAnalyticsController     GET  /admin/analytics/*
    ├── AdminKnowledgeController     CRUD /admin/knowledge + file upload
    ├── AdminDataSourcesController   GET/PATCH /admin/data-sources
    ├── AdminHandoffsController      GET/PATCH /admin/handoffs
    ├── AdminPlaygroundController    POST /admin/playground/chat
    ├── AdminSystemPromptController  GET/PUT /admin/system-prompt
    ├── AdminVoiceSystemPromptController GET/PUT /admin/voice-system-prompt
    ├── AdminVoiceAnalyticsController    GET /admin/voice-analytics/* + POST /voice/log-turn
    ├── AdminSessionAnalyticsController  GET /admin/session-analytics/* + POST /admin/trigger-session-analysis
    └── AdminAuthGuard               session-based route guard
```

---

## RAG pipeline deep dive

Every call to `POST /chat` — whether from the browser text chat or from the voice service — goes through `ChatService.ask()`, which calls `ChatService.runRag()` internally.

### Request path

```
POST /chat
  │
  ├─ 1. Session ID resolution
  │       New UUID if not provided. Carries conversation continuity.
  │
  ├─ 2. Query enrichment
  │       If conversationHistory is provided, the last 2 Q&A turns are
  │       prepended to the question to give the embedding model context
  │       for follow-up questions ("what about her backend skills?").
  │
  ├─ 3. Embedding  [EmbeddingService.embedQuery()]
  │       Prefixed with "Represent this sentence for searching relevant
  │       passages: " as required by the BGE model card.
  │       Runs locally via ONNX Runtime — no external API call.
  │
  ├─ 4. pgvector cosine search  [retrieveTopChunks()]
  │       SELECT ... 1 - (embedding <=> $1::vector) AS similarity
  │       FROM knowledge_chunks ORDER BY embedding <=> $1::vector LIMIT 5
  │       Fetches the 5 nearest neighbours by cosine distance.
  │
  ├─ 5. Multi-signal ranking  [filterAndRankChunks()]
  │       Base score = cosine similarity.
  │       + 0.10 for title keyword match
  │       + 0.15 for experience/years question + matching chunk
  │       + 0.12 for skills/technology question + matching chunk
  │       + 0.12 for project/work question + matching chunk
  │       + 0.08 for voice + short chunk with concrete data (numbers)
  │       - 0.05 for voice + chunk > 800 chars (prefer concise for TTS)
  │       - 0.03 diversity penalty for near-duplicate title chunks
  │       Top 3 of 5 candidates selected.
  │
  ├─ 6. System prompt resolution
  │       If X-Voice-System-Prompt header is present → use that.
  │       Otherwise → SELECT value FROM settings WHERE key='system_prompt'.
  │
  ├─ 7. LLM call  [callOpenRouter()]
  │       Model: OPENROUTER_VOICE_MODEL for voice, OPENROUTER_MODEL for chat.
  │       Context assembled as "[doc_title]\ncontent\n\n---\n\n..." blocks.
  │       max_tokens: 400 for both channels.
  │       temperature: 0.7.
  │       Reasoning leak stripping applied to response.
  │
  ├─ 8. Handoff evaluation
  │       isLowConfidence = topChunk.similarity < LOW_CONFIDENCE_THRESHOLD (0.4)
  │       isUserRequested = HANDOFF_PHRASES keyword match on the question
  │       needsHandoff = isLowConfidence || isUserRequested
  │
  └─ 9. Async conversation logging  (text chat only, non-blocking)
          INSERT INTO conversations (session_id, question, answer,
            sources, retrieved_similarity_scores)
```

### Voice vs. text differences

| Aspect | Text chat | Voice |
|---|---|---|
| LLM model | `OPENROUTER_MODEL` | `OPENROUTER_VOICE_MODEL` |
| System prompt | From `settings` table | From `X-Voice-System-Prompt` header |
| Conversation logging | `conversations` table (async) | `voice_turns` table via `/voice/log-turn` |
| Chunk selection | Standard | Voice-specific score adjustments |
| Source detection | Default | `X-Source: voice` or voice prompt header present |

### Reasoning leak stripping

Some LLMs intermittently output chain-of-thought tokens even when not asked. `stripLeakedReasoning()` removes:
- `<think>…</think>` and `<reasoning>…</reasoning>` XML blocks
- Lines starting with reasoning indicators (`Let me think`, `Based on the context`, etc.)
- Trailing whitespace and blank lines left by removal

If stripping results in an empty response, a safe fallback string is returned.

### Handoff detection

`LOW_CONFIDENCE_THRESHOLD = 0.4` and `HANDOFF_PHRASES` are both defined in `src/shared/constants.ts` as a single source of truth used by `ChatService` (for triggering) and `AdminAnalyticsController` (for reporting).

---

## Embedding service

`EmbeddingService` wraps `@huggingface/transformers` running `Xenova/bge-small-en-v1.5` via ONNX Runtime, entirely in-process.

```typescript
// Query embedding (used at search time)
embedQuery(text: string): Promise<number[]>
// Prepends BGE search prefix automatically.

// Document embedding (used at ingest time)
embedDocument(title: string, content: string): Promise<number[]>
// Concatenates title + "\n\n" + content, no prefix.
// Matches the ingest.js pattern exactly.
```

The model cache is placed at `~/.cache/transformers` (outside the project directory) to prevent the NestJS file watcher from triggering hot-reload loops during model downloads.

The service implements `OnModuleInit` — the model loads once at application startup. Any startup failure throws, preventing the application from serving requests with a broken embedding pipeline.

---

## Admin module

All admin routes require an active session set by `POST /admin/login`. The `AdminAuthGuard` checks `request.session.isAdmin === true`.

### Knowledge management (`AdminKnowledgeController`)

Handles the full lifecycle of the knowledge base:

**File upload pipeline:**
1. `FileInterceptor` receives the file in memory (no disk write).
2. `extractText()` dispatches to the correct parser by MIME type and extension:
   - `.md`, `.txt` → UTF-8 decode
   - `.docx` → `mammoth.extractRawText()`
   - `.pdf` → `pdf-parse`
   - `.xlsx`, `.xls`, `.csv` → `xlsx` sheet-to-JSON
3. `chunkText()` splits into ~800-word chunks with ~100-word overlap.
4. Each chunk is embedded via `EmbeddingService.embedDocument()`.
5. All chunks are inserted with `source_name = original filename`.

The `source_name` field enables atomic deletion of all chunks from a single uploaded file via `DELETE /admin/knowledge/by-source/:sourceName`.

**Manual document creation** follows the same embed-and-insert path but accepts a single title and content body via JSON.

**Edit and re-embed** — `PUT /admin/knowledge/:id` re-runs the full embedding for the updated content, keeping the vector in sync.

### Playground (`AdminPlaygroundController`)

`POST /admin/playground/chat` calls `ChatService.runRag()` directly and returns the answer plus the raw retrieved chunks with similarity scores and content previews. Intended for testing retrieval quality without needing to use external scripts.

### System prompts

`GET/PUT /admin/system-prompt` and `GET/PUT /admin/voice-system-prompt` read and write the `settings` table. The voice endpoint (`GET /admin/voice-system-prompt`) is publicly accessible (no session guard) so the voice service can fetch it on startup and on TTL refresh without an admin session.

---

## Session analytics

`SessionAnalyticsService` generates structured analysis of completed conversations using an LLM. It is designed to never block the primary request path — all analysis runs asynchronously and errors are caught and logged without re-throwing.

### Analysis output schema

```typescript
{
  summary: string;           // 1-2 sentence description of the conversation
  caller_intent: string;     // "recruiting_inquiry" | "technical_discussion" | etc.
  topics: string[];          // ["React development", "AI automation", ...]
  interest_areas: string[];  // Most engaged subjects
  sentiment: string;         // "professional" | "curious" | "enthusiastic" | ...
  outcome: string;           // "information_provided" | "contact_requested" | ...
}
```

### Scheduler

`SessionAnalyticsSchedulerService` runs on a configurable interval (default: 15 minutes). It:

1. Queries both `conversations` and `voice_turns` for sessions that:
   - Have no existing `session_analytics` record.
   - Had their last turn more than `SESSION_INACTIVITY_THRESHOLD_MINUTES` ago (default: 30 minutes).
   - Had at least one turn within the past 24 hours (avoids processing ancient sessions).
2. Processes sessions in configurable-size batches (default: 3 concurrent).
3. Retries failed analyses once before giving up.
4. Sessions can also be triggered immediately via `POST /admin/trigger-session-analysis`, a server-to-server endpoint called by the voice service on session end (guarded by `X-Internal-Token`).

### Fallback analysis

If the LLM call fails, `generateFallbackAnalysis()` uses keyword matching to extract topics from the conversation text. This ensures the `session_analytics` table is never left with a permanent gap due to a transient API failure.

---

## Database layer

`DbService` manages the PostgreSQL connection pool and performs idempotent schema initialization on every startup.

### Connection pool

```typescript
new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },  // Aiven and most managed services require SSL
  max: 10,
})
```

### Schema initialization

`ensureSchema()` runs at `OnModuleInit`. It uses `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, and `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` — all operations are safe to run repeatedly on an existing database. This means no migration runner is required for additive changes.

The method also seeds initial data on a fresh database:
- Default chat system prompt in `settings`.
- Default voice system prompt in `settings`.
- Four placeholder data source rows in `data_sources` (LinkedIn, GitHub, Blog RSS, Manual).

### All tables

```sql
knowledge_chunks (
  id          SERIAL PRIMARY KEY,
  doc_title   TEXT NOT NULL,
  content     TEXT NOT NULL,
  embedding   vector,            -- pgvector column
  source_name TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ DEFAULT now()
)

conversations (
  id                          SERIAL PRIMARY KEY,
  session_id                  TEXT NOT NULL,
  question                    TEXT NOT NULL,
  answer                      TEXT NOT NULL,
  sources                     JSONB NOT NULL DEFAULT '[]',
  retrieved_similarity_scores JSONB NOT NULL DEFAULT '[]',
  created_at                  TIMESTAMPTZ DEFAULT now()
)

voice_turns (
  id         SERIAL PRIMARY KEY,
  session_id TEXT NOT NULL,
  question   TEXT NOT NULL,
  answer     TEXT NOT NULL,
  stt_raw    TEXT,
  latency_ms INT DEFAULT 0,
  stt_ms     INT DEFAULT 0,
  llm_ms     INT DEFAULT 0,
  tts_ms     INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
)

handoff_requests (
  id                  SERIAL PRIMARY KEY,
  session_id          TEXT NOT NULL,
  trigger_reason      TEXT NOT NULL CHECK (trigger_reason IN ('low_confidence','user_requested','proactive')),
  triggering_question TEXT NOT NULL,
  contact_name        TEXT,
  contact_email       TEXT,
  message             TEXT,
  status              TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','resolved')),
  created_at          TIMESTAMPTZ DEFAULT now()
)

settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
)

data_sources (
  id          SERIAL PRIMARY KEY,
  type        TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'placeholder',
  description TEXT,
  config      JSONB DEFAULT '{}',
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
)

session_analytics (
  id                       SERIAL PRIMARY KEY,
  session_id               TEXT NOT NULL,
  source                   TEXT NOT NULL CHECK (source IN ('voice','chat')),
  summary                  TEXT,
  caller_intent            TEXT,
  topics                   JSONB DEFAULT '[]',
  interest_areas           JSONB DEFAULT '[]',
  sentiment                TEXT,
  outcome                  TEXT,
  turn_count               INT DEFAULT 0,
  session_duration_seconds INT DEFAULT 0,
  created_at               TIMESTAMPTZ DEFAULT now(),
  updated_at               TIMESTAMPTZ DEFAULT now()
)
```

---

## Authentication and security

### Session-based admin auth

```typescript
// main.ts
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  name: 'aroona.sid',
  proxy: true,
  cookie: {
    httpOnly: true,
    secure: isProduction,          // HTTPS only in production
    sameSite: isProduction ? 'none' : 'lax',  // 'none' for cross-domain in production
    maxAge: 8 * 60 * 60 * 1000,   // 8-hour expiry
  },
}));
```

`POST /admin/login` sets `request.session.isAdmin = true` on successful password comparison. `AdminAuthGuard` checks this flag on every protected route. `POST /admin/logout` calls `request.session.destroy()`.

### Input validation

The application uses NestJS `ValidationPipe` globally with:
```typescript
{
  whitelist: true,           // Strip properties not in DTO
  forbidNonWhitelisted: true, // 400 if unknown properties are sent
  transform: true,           // Auto-cast primitive types
}
```

All request bodies have corresponding DTO classes with `class-validator` decorators (`@IsString`, `@IsEmail`, `@IsUUID`, `@MaxLength`, `@IsIn`, `@IsOptional`, etc.).

### CORS

```typescript
app.enableCors({
  origin: process.env.CORS_ORIGINS.split(','),
  methods: ['GET','POST','PUT','DELETE','PATCH','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
  credentials: true,
})
```

Origins are configured explicitly from environment variables, never wildcard in production.

### SQL injection protection

All database queries use parameterized placeholders:
```typescript
await this.db.query(
  'SELECT * FROM knowledge_chunks WHERE id = $1',
  [id]
);
```
No string interpolation in SQL. The one exception is a `safeDays` integer already clamped to `Math.min(days, 90)` used in a `INTERVAL` literal — no user-controlled string reaches the query.

### Proxy trust

```typescript
app.getHttpAdapter().getInstance().set('trust proxy', 1);
```

Required for correct IP detection and secure cookie handling when deployed behind Render or Cloudflare reverse proxy.

---

## Environment variables

```env
# ── Database ────────────────────────────────────────────────────────────────
DATABASE_URL=postgresql://user:password@host:5432/dbname

# ── LLM (OpenRouter) ────────────────────────────────────────────────────────
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=deepseek/deepseek-chat             # Text chat and playground
OPENROUTER_VOICE_MODEL=meta-llama/llama-3.1-8b-instruct:free  # Voice channel

# ── Admin ───────────────────────────────────────────────────────────────────
ADMIN_PASSWORD=<strong password>
SESSION_SECRET=<32+ char random string>             # express-session signing key

# ── CORS and server ─────────────────────────────────────────────────────────
FRONTEND_URL=https://your-frontend.vercel.app       # Used as fallback CORS origin
CORS_ORIGINS=https://your-frontend.vercel.app       # Comma-separated allowed origins
NODE_ENV=production
PORT=3000

# ── Session analytics tuning (optional) ─────────────────────────────────────
SESSION_ANALYTICS_INTERVAL_MINUTES=15              # Scheduler run interval
SESSION_ANALYTICS_MAX_CONCURRENT=3                 # Parallel sessions per batch
SESSION_ANALYTICS_RETRY_COUNT=1                    # Retries on LLM failure
SESSION_INACTIVITY_THRESHOLD_MINUTES=30            # Minutes idle before analysis
```

---

## API reference
- *Swagger API Doccumentation*: https://aroona-virtualassistant-backend.onrender.com/api-docs
- *OpenAPI JSON*: https://aroona-virtualassistant-backend.onrender.com/api-docs-json
### Public endpoints (no auth)

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/health` | — | `{ status: "ok" }` |
| `POST` | `/chat` | `{ question, sessionId?, conversationHistory? }` | `{ answer, sources, sessionId, needsHandoff, handoffReason }` |
| `POST` | `/handoff` | `{ sessionId, triggerReason, triggeringQuestion, name, email, message? }` | `{ ok: true }` |
| `POST` | `/voice/log-turn` | `{ session_id, question, answer, latency_ms?, stt_ms?, llm_ms?, tts_ms? }` | `{ ok: true }` |
| `GET` | `/admin/voice-system-prompt` | — | `{ prompt: string }` |
| `POST` | `/admin/trigger-session-analysis` | `{ sessionId, source }` | `{ ok: true }` |

### Admin endpoints (session required)

**Auth**

| Method | Path | Body | Response |
|---|---|---|---|
| `POST` | `/admin/login` | `{ password }` | `{ ok: true }` |
| `POST` | `/admin/logout` | — | `{ ok: true }` |

**Analytics**

| Method | Path | Query | Response |
|---|---|---|---|
| `GET` | `/admin/analytics/summary` | — | Totals and 7/30-day counts |
| `GET` | `/admin/analytics/conversations` | `page`, `limit` | Paginated session list |
| `GET` | `/admin/analytics/low-confidence` | `page`, `limit` | Queries below similarity threshold |
| `GET` | `/admin/analytics/sessions/:sessionId` | — | Full message thread |

**Knowledge**

| Method | Path | Body / Param | Response |
|---|---|---|---|
| `GET` | `/admin/knowledge` | — | All chunks with previews |
| `GET` | `/admin/knowledge/sources` | — | Grouped source files with chunk counts |
| `GET` | `/admin/knowledge/:id` | — | Single chunk full content |
| `POST` | `/admin/knowledge` | `{ title, content }` | `{ id, created_at }` |
| `POST` | `/admin/knowledge/upload` | `multipart/form-data file` | `{ ok, source_name, chunks_created, ids }` |
| `PUT` | `/admin/knowledge/:id` | `{ title, content }` | `{ ok: true }` |
| `DELETE` | `/admin/knowledge/:id` | — | `{ ok: true }` |
| `DELETE` | `/admin/knowledge/by-source/:sourceName` | — | `{ ok, deleted }` |

**System prompts**

| Method | Path | Body | Response |
|---|---|---|---|
| `GET` | `/admin/system-prompt` | — | `{ prompt: string }` |
| `PUT` | `/admin/system-prompt` | `{ prompt }` | `{ ok: true }` |
| `PUT` | `/admin/voice-system-prompt` | `{ prompt }` | `{ ok: true }` |

**Voice analytics**

| Method | Path | Query | Response |
|---|---|---|---|
| `GET` | `/admin/voice-analytics/summary` | — | Totals, averages, 7/30-day counts |
| `GET` | `/admin/voice-analytics/sessions` | `page`, `limit` | Paginated session list with avg latency |
| `GET` | `/admin/voice-analytics/sessions/:sessionId` | — | Full turn list with all latency fields |
| `GET` | `/admin/voice-analytics/unanswered` | `page`, `limit` | Turns where agent lacked information |

**Session analytics**

| Method | Path | Query | Response |
|---|---|---|---|
| `GET` | `/admin/session-analytics/summary` | — | Cross-channel totals, top intents, top topics |
| `GET` | `/admin/session-analytics/sessions` | `page`, `limit`, `source?` | Paginated analyzed sessions |
| `GET` | `/admin/session-analytics/sessions/:sessionId` | — | Analytics + full turn history |
| `GET` | `/admin/session-analytics/intents` | `days` (max 90) | Intent breakdown by date |
| `GET` | `/admin/session-analytics/topics` | `days` (max 90) | Top topics with source breakdown |

---

## Local development

```bash
# Install dependencies
npm install

# Start in watch mode (auto-restart on file changes)
npm run start:dev

# Production build
npm run build
npm run start:prod

# Run unit tests
npm run test

# Run e2e tests
npm run test:e2e

# Type-check without emitting
npx tsc --noEmit

# Lint and auto-fix
npm run lint
```

The backend starts on `http://localhost:3000` by default. Set `PORT` in `.env` to change it.

On first startup against an empty database, `DbService.ensureSchema()` creates all tables, indexes, and seed data automatically. No separate migration step is needed.

---

## Project conventions

- **Controllers are thin.** They parse and validate HTTP input, then delegate to services or the database. Business logic lives in services.
- **Async logging is fire-and-forget.** Conversation and turn logging uses `.catch()` to log errors without ever throwing into the request path. Observability never degrades user-facing latency.
- **Single source of truth for thresholds.** `LOW_CONFIDENCE_THRESHOLD` and `HANDOFF_PHRASES` are defined once in `src/shared/constants.ts` and imported everywhere they are needed.
- **All SQL uses parameterized queries.** No string interpolation of user input into SQL.
- **Idempotent schema changes.** Every DDL statement uses `IF NOT EXISTS` or `IF NOT EXISTS` column addition so the backend can be restarted safely against a production database without manual migration.
- **DTOs on every endpoint.** Even internal server-to-server endpoints (like `/voice/log-turn`) have DTO classes so `class-validator` enforces the contract.
