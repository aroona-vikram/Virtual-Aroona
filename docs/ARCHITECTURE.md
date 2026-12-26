# System architecture

## Context

Three independently deployable services share one PostgreSQL database:

```mermaid
flowchart TB
  U[Browser visitor] --> W[apps/web — Next.js 16, Vercel]
  U --> V[apps/voice — FastAPI + Pipecat, Render]
  W -->|HTTPS REST| A[apps/api — NestJS 11, Render]
  V -->|HTTPS REST| A
  A --> DB[(PostgreSQL + pgvector, Aiven)]
  A -->|inference| OR[OpenRouter LLMs]
  A -->|embeddings| EM[Xenova/bge-small-en-v1.5, in-process]
  V -->|STT/TTS| DG[Deepgram]
```

## Request paths

**Text chat.** The web client stores a `sessionId` (created server-side on
first turn) and messages in `localStorage`. `POST /chat` runs the shared RAG
pipeline: query embedding → pgvector cosine retrieval (top-5) → relevance
filtering and re-ranking (top-3) → prompt assembly → OpenRouter call. The
response carries the answer, distinct source titles, the session id, and
`needsHandoff` with its reason. Conversation logging is fire-and-forget so the
user's latency path never includes analytics writes.

**Voice.** The browser opens a WebSocket to the Python service, streams 16 kHz
PCM16 from an `AudioWorklet` in 512-sample frames. Pipecat's Silero VAD +
Deepgram STT produce final transcripts; the service calls the backend's
`runRag` path with a voice-specific system prompt, streams the answer back as
PCM16 TTS chunks scheduled on the browser's audio clock, and supports
barge-in: an interruption frame bumps a playback-generation counter so stale
`onended` callbacks cannot act. Turn and session telemetry is POSTed to
`/voice/log-turn`; on session end the service calls the internal
`trigger-session-analysis` endpoint with the shared server-to-server secret.

**Analytics.** Conversations accumulate per session id. A NestJS scheduler
marks sessions inactive after a configured threshold and runs an LLM
summarisation pass under a bounded-concurrency semaphore with retries, writing
session summaries that the admin panel renders.

## Retrieval design

- Embeddings: `Xenova/bge-small-en-v1.5` (384 dimensions) executed in-process
  via `@huggingface/transformers`, loaded lazily after `app.listen()` and
  warmed in the background so cold starts stay healthy on Render's free tier.
- Storage: `knowledge_chunks(doc_title, content, embedding VECTOR(384),
  source_name, created_at)` with an IVFFlat cosine index (`lists = 10`,
  sized for a small corpus).
- Retrieval: cosine similarity via `<=>` ordering, top-5 candidates, then
  metadata-aware re-ranking — keyword/title matches and question-type boosts
  (experience, skills, projects) lift the most defensible chunks — before
  selecting the best 3 for the prompt.
- Grounding contract: the system prompt (editable per channel from the admin
  panel) restricts answers to provided context. Below-threshold top similarity
  sets `needsHandoff: low_confidence`; contact-intent phrases set
  `needsHandoff: user_requested`.

## Data model

| Table | Purpose |
| --- | --- |
| `knowledge_chunks` | Chunk text, title, 384-dim vector, source file, timestamps |
| `settings` | Key/value store for chat and voice system prompts |
| `conversations` | Per-turn question/answer with sources JSON and retrieved similarity scores |
| `voice_turns` | Voice telemetry per session (see `docs/API.md`) |
| `sessions` / session analytics tables | Inactivity tracking and LLM-written session summaries surfaced in the admin panel |
| `handoffs` | Contact-form submissions captured when grounding fails or the visitor asks to connect |

Schema bootstrap is idempotent: the DbService creates the vector extension,
tables, indexes and missing columns at startup, and `scripts/schema.sql`
documents the canonical baseline.

## Security architecture

- Public surface: `/chat`, `/handoff`, `/health`, `/voice/log-turn`.
- Admin surface: `/admin/*` behind an express-session cookie (`httpOnly`,
  `secure`, `sameSite` configured per environment); login compares SHA-256
  digests with `timingSafeEqual`.
- Internal surface: `trigger-session-analysis` accepts server-to-server calls
  with `X-Internal-Token`; browser clients never hold this secret.
- Rate limiting: salted-IP hashed counters bounding sessions/hour and
  turns/day, plus concurrent-session, duration and per-session-turn caps on
  the voice path.
- TLS everywhere: HTTPS between services, encrypted Postgres with optional
  full CA verification via `DB_CA_CERT`.

## Trade-offs

- In-process embeddings (vs. a hosted embedding API): removes a network hop
  and per-call cost, at the price of memory and a model warm-up — mitigated
  by lazy load + background warm-up.
- Small local embedding model (384-d) (vs. large API models): cheap and fast;
  compensated in retrieval quality by metadata-aware re-ranking on top of raw
  cosine scores.
- Two LLM models (reasoning-quality chat model, small non-reasoning voice
  model): voice needs short latency and must never leak chain-of-thought
  reasoning into spoken audio.
- Session-cookie single-password admin (vs. user accounts/JWT): right-sized
  for a single operator; documented as roadmap work.
