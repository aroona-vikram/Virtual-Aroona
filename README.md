# Virtual Aroona

**An AI portfolio agent that answers questions about its author — retrieval-grounded chat, a real-time voice call, and an admin panel with session analytics.**

Live demo: **https://virtual-aroona.vercel.app**

Most portfolios describe an engineer. This one *is* the engineer's work: a full-stack, three-service system with a RAG pipeline over pgvector, a WebSocket voice agent with barge-in interruption handling, background LLM session analytics, and an authenticated admin panel that can edit the knowledge base and system prompts while the agent is live.

- Chat with grounded answers and inline source citations — [demo](https://virtual-aroona.vercel.app/chat)
- Talk to it: browser mic → Pipecat/Deepgram voice call with streaming PCM playback — [voice](https://virtual-aroona.vercel.app/voice)
- Watch it: recorded walkthrough — [demo video](https://virtual-aroona.vercel.app/demo)
- Admin panel: analytics, knowledge CRUD with live re-embedding, prompt editor, RAG playground (login-gated)

## What is inside

| Service | Stack | Responsibility |
| --- | --- | --- |
| `apps/web` | Next.js 16, React 19, Tailwind | Public chat/voice/demo UI and the admin panel |
| `apps/api` | NestJS 11, PostgreSQL + pgvector | RAG pipeline, handoff capture, session analytics, admin API |
| `apps/voice` | Python, FastAPI, Pipecat, Deepgram | WebSocket voice agent: STT, LLM turn, streaming TTS, interruptions |
| `scripts/` | Node.js | Ingestion, re-ingestion, prompt updates, RAG diagnostics |
| `sample-data/` | Markdown | Fictional knowledge base used for local runs and tests |

The chat and voice channels share one backend, one knowledge base and one
retrieval path; the voice service supplies its own system prompt and receives
grounded answers from the same `runRag` pipeline used by the public chat
endpoint.

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Client
    W[Next.js web app] -->|POST /chat| A
    W -->|WSS| V
  end
  subgraph Backend
    A[NestJS API] --> RAG[RAG pipeline]
    RAG --> E[bge-small embeddings]
    RAG --> PG[(PostgreSQL + pgvector)]
    RAG --> OR[OpenRouter LLM]
    A --> SA[Session analytics scheduler]
    SA --> OR
  end
  subgraph Voice service
    V[Pipecat bot] -->|Deepgram STT| DG[Deepgram]
    V -->|grounded answer request| A
    V -->|Deepgram TTS| DG
  end
```

Full component diagram, data flow, and data model: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quick start

Prerequisites: Node.js 20+, Python 3.11+, a PostgreSQL instance with the
pgvector extension (e.g. Aiven), and OpenRouter/Deepgram API keys.

```bash
npm install                       # installs the web + api workspaces
cp apps/api/.env.example  apps/api/.env      # fill DATABASE_URL, keys
cp apps/web/.env.example apps/web/.env.local  # point at your backend URL
node scripts/ingest.js            # embeds sample-data/ into pgvector
npm run dev:api                   # backend on :3000
npm run dev:web                   # frontend on :3001
```

The voice service is optional for local chat development:

```bash
cd apps/voice
pip install -r requirements.txt
cp .env.example .env              # fill Deepgram key
python server.py                  # WebSocket agent on :7860
```

Full environment-variable reference and deployment guides:
[`docs/SETUP.md`](docs/SETUP.md), [`docs/deployment-cloud.md`](docs/deployment-cloud.md).

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/VISION.md`](docs/VISION.md) | Why this project exists, goals and non-goals |
| [`docs/PRD.md`](docs/PRD.md) | User stories, requirements, success measures |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System design, data flow, data model |
| [`docs/API.md`](docs/API.md) | Endpoint reference |
| [`docs/SETUP.md`](docs/SETUP.md) | Prerequisites, env vars, run and deploy |
| [`docs/TESTING.md`](docs/TESTING.md) | Test strategy and known gaps |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Done, next, later |
| [`docs/JOURNEY.md`](docs/JOURNEY.md) | Engineering decisions and lessons |
| [`docs/AUDIT.md`](docs/AUDIT.md) | Independent QA/security audit summary and fixes |
| [`docs/adr/`](docs/adr/) | Architecture decision records |

## Engineering highlights

- **Grounding as a feature, not a claim**: retrieval confidence drives behaviour — below-threshold similarity or an explicit request flips the agent into a contact handoff instead of guessing.
- **Lazy model loading with warm-up**: the embedding model loads after `app.listen()` so Render health checks pass in seconds, then a background warm-up removes first-query latency.
- **Gapless streaming TTS**: audio chunks are scheduled on the `AudioContext` clock rather than chained through `onended` callbacks, which removes per-chunk resampling clicks; interruption is handled with a playback-generation counter.
- **Analytics without blocking the request path**: conversations are logged fire-and-forget; a bounded-concurrency scheduler summarises finished sessions with a second LLM pass on an interval.
- **Operable from day one**: admin endpoints can re-embed an edited chunk, swap system prompts per channel, and re-ingest the whole knowledge base atomically per source file.

## License

[MIT](LICENSE) © Aroona Vikram — [LinkedIn](https://linkedin.com/in/aroona-vikram) · [GitHub](https://github.com/aroona-vikram)
