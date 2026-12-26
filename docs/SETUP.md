# Setup

## Prerequisites

- Node.js 20+ and npm (workspaces for `apps/web` and `apps/api`)
- Python 3.11+ (voice service only)
- PostgreSQL with the `pgvector` extension enabled (Aiven, Supabase, or local
  Postgres with `CREATE EXTENSION vector`)
- API keys: OpenRouter (LLM), Deepgram (voice STT/TTS)

## Environment variables

Every variable below has a placeholder entry in the matching `.env.example`.
Real values are never committed; production values live only in the Vercel,
Render and Aiven consoles.

### `apps/api` (NestJS backend)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string (`sslmode=require` for Aiven) |
| `DB_CA_CERT` | optional | Aiven CA PEM (contents or path) for verified TLS |
| `OPENROUTER_API_KEY` | yes | LLM inference |
| `OPENROUTER_MODEL` / `OPENROUTER_VOICE_MODEL` | yes | Chat / voice model ids |
| `ADMIN_PASSWORD` | yes | Admin login (compared timing-safely) |
| `SESSION_SECRET` | yes | Session cookie signing key |
| `INTERNAL_API_SECRET` | yes | Server-to-server token for `trigger-session-analysis` |
| `CORS_ORIGINS` | yes | Allowed browser origins |
| `SESSION_ANALYTICS_*`, `SESSION_INACTIVITY_THRESHOLD_MINUTES` | yes | Scheduler cadence and thresholds |
| `REQUEST_TIMEOUT_MS`, `DATABASE_POOL_SIZE` | optional | Tuning |

### `apps/web` (Next.js frontend)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | yes | Backend base URL (no trailing slash) |
| `NEXT_PUBLIC_VOICE_SERVICE_URL` | yes | Voice WebSocket URL |

### `apps/voice` (Pipecat service)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DEEPGRAM_API_KEY` | yes | STT/TTS |
| `DEEPGRAM_STT_MODEL`, `DEEPGRAM_TTS_VOICE`, `DEEPGRAM_TTS_SPEED` | optional | Voice tuning |
| `CHAT_API_URL`, `BACKEND_URL` | yes | Backend endpoints used by the bot |
| `INTERNAL_API_SECRET` | yes | Same value as backend, server-side only |
| `OPENROUTER_API_KEY`, `OPENROUTER_VOICE_MODEL` | yes | Voice-answer generation |
| `RATE_LIMIT_IP_SALT` | yes | Salted IP hashing |
| Rate-limit/turn caps (`SESSIONS_PER_IP_PER_HOUR`, …) | optional | Abuse bounds |

## Local run

```bash
npm install
cp apps/api/.env.example apps/api/.env      # fill required values
cp apps/web/.env.example apps/web/.env.local
node scripts/ingest.js                      # embeds sample-data/*.md
npm run dev:api                             # http://localhost:3000
npm run dev:web                             # http://localhost:3001
```

Verify: `GET http://localhost:3000/health` returns `{ status: 'ok' }`, then
open `http://localhost:3001/chat` and ask a question that the sample
knowledge base can answer (e.g. "What is Jordan's tech stack?").

Voice (optional):

```bash
cd apps/voice
pip install -r requirements.txt
cp .env.example .env                        # fill Deepgram key, backend URL
python server.py                            # ws://localhost:7860/ws
```

## Knowledge base

Place markdown knowledge files (one `## Doc N: Title` section per chunk) in a
folder and run `KNOWLEDGE_DIR=./your-folder node scripts/ingest.js`; the
default folder is `sample-data/`. Re-ingestion through the admin API:

```bash
ADMIN_PASSWORD=<password> BACKEND_URL=http://localhost:3000 \
  KB_FILE=./your-folder/your-kb.md node scripts/reingest-knowledge.js
```

Chunks can also be edited, re-embedded or deleted per source file from
`/admin/knowledge`.

## Deployment

- Frontend → Vercel (root directory `apps/web`)
- Backend → Render (root directory `apps/api`)
- Voice service → Render (root directory `apps/voice`)
- Database → Aiven Postgres with pgvector enabled

Full step-by-step host configuration: [`deployment-cloud.md`](deployment-cloud.md)
and [`deployment-production.md`](deployment-production.md).

## Operational scripts

| Script | Purpose |
| --- | --- |
| `scripts/schema.sql`, `scripts/schema.js` | Canonical schema baseline/bootstrap |
| `scripts/ingest.js` | Embed a knowledge folder into pgvector |
| `scripts/reingest-knowledge.js` | Re-ingest one file through the admin API |
| `scripts/update-chat-prompt.js`, `scripts/update-voice-prompt.js` | Prompt updates |
| `scripts/diagnose-rag.js`, `scripts/test-years-query.js` | Retrieval diagnostics |
| `scripts/test-production-auth.sh` | Cross-origin session-cookie auth probe |
