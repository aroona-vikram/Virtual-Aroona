# API reference

Base URL: `https://aroona-virtualassistant-backend.onrender.com` (production)
or `http://localhost:3000` locally. Swagger/OpenAPI is generated at
`/api-docs`. All request/response bodies are JSON unless noted.

## Public endpoints

### `POST /chat`

Ask the agent a question.

Request: `{ "question": "string", "sessionId": "uuid (optional)" }`
Response: `{ "answer", "sources": string[], "sessionId", "needsHandoff": boolean, "handoffReason": "low_confidence" | "user_requested" | null }`

Errors: `400` validation (readable message, e.g. malformed `sessionId`),
`429` rate limited, `503/500` upstream or infrastructure failure.

### `POST /handoff`

Persist a contact request captured from the handoff form.
Request: visitor name, contact detail and message fields (see
`HandoffForm` component / DTO for exact shape). Response `{ ok: true }`.

### `GET /health`

Liveness probe. Response includes status and optional rate-limiter stats
when enabled.

### `POST /voice/log-turn`

Telemetry from the voice service: per-turn timing, transcript metadata and
session id. Used by the admin voice-analytics views.

## Admin endpoints (session cookie required)

Obtain the cookie via `POST /admin/login` with `{ "password": "..." }`; the
browser then sends `aroona.sid` automatically. Login failures return `401`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/admin/analytics` | Aggregate conversation metrics |
| GET | `/admin/session-analytics` | Session-level analytics listings |
| GET | `/admin/session-analytics/:id` | Single session detail incl. summaries |
| GET | `/admin/voice-analytics` | Voice turn/session listings |
| GET | `/admin/handoffs` | Contact-form submissions review |
| GET | `/admin/data-sources` | Knowledge source inventory |
| GET | `/admin/knowledge/sources` | Grouped source files with chunk counts |
| GET | `/admin/knowledge/:id` | Single chunk content |
| POST | `/admin/knowledge/upload` | `multipart/form-data` file ingest (atomic per source) |
| PUT | `/admin/knowledge/:id` | Edit chunk; embedding recomputed on save |
| DELETE | `/admin/knowledge/:id` | Delete one chunk |
| DELETE | `/admin/knowledge/by-source/:sourceName` | Delete all chunks of a source file |
| GET/PUT | `/admin/system-prompt` | Chat system prompt read/update |
| GET/PUT | `/admin/voice-system-prompt` | Voice system prompt read/update |
| POST | `/admin/playground` | Run the RAG pipeline against a candidate prompt/chunks without going live |
| POST | `/admin/logout` | Destroy admin session |

## Internal endpoint (server-to-server)

### `POST /admin/trigger-session-analysis`

Request: `{ "sessionId": "...", "source": "voice" }`, header
`X-Internal-Token: <INTERNAL_API_SECRET>`. Triggers immediate LLM
summarisation of a finished session; the scheduler also runs this on an
interval for inactive sessions. Returns `{ ok: true }`; missing/invalid token
yields `401` (the guard fails closed when the secret is unset).

## Error shape

Validation and business errors return
`{ "message": "human-readable reason", "statusCode": 4xx }`. The chat frontend
surfaces `message` directly; raw stack traces are never returned.
