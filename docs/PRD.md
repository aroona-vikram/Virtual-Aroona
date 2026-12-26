# Product requirements

## Personas

- **Visitor (recruiter/engineer)**: arrives cold, wants fast, credible signal
  about the author's skills and experience; may prefer talking over typing.
- **Operator (the author)**: maintains the knowledge base and prompts, watches
  analytics, must be able to change behaviour without a redeploy.

## User stories

1. As a visitor, I can ask free-text questions about the author's experience,
   skills and projects, and receive a concise answer citing the knowledge-base
   sections it came from.
2. As a visitor, when my question falls outside the knowledge base or asks for
   contact, I am offered a handoff form rather than a fabricated answer.
3. As a visitor, I can start a voice call from the browser and hold a natural
   conversation, including interrupting the agent mid-answer.
4. As a visitor, I can watch a recorded demo without granting microphone
   access.
5. As an operator, I can log into an admin panel and view conversation,
   session and voice-turn analytics.
6. As an operator, I can upload, edit, re-embed or delete knowledge chunks
   and whole source files, with embeddings recomputed on save.
7. As an operator, I can edit the chat and voice system prompts and try them
   in a RAG playground before they go live.

## Functional requirements

- FR-1 Grounding: every answer is generated only from retrieved chunks;
  similarity scores and sources are returned with each response.
- FR-2 Handoff: `needsHandoff` is set by low retrieval confidence or explicit
  contact intent; the contact form persists to the database.
- FR-3 Channels: text chat via `POST /chat`; voice via WebSocket session to
  the Python service, which calls the same RAG pipeline with a voice-specific
  prompt and token budget.
- FR-4 Analytics: conversations and voice turns are logged per session id; a
  scheduler summarises inactive sessions with an LLM pass under a concurrency
  cap and retry budget.
- FR-5 Admin: session-cookie-guarded endpoints for analytics, knowledge CRUD,
  prompt management, handoff review and a playground.
- FR-6 Abuse control: per-IP hashed rate limits on sessions and turns,
  concurrent-session cap, session-duration and turn caps on the voice path.

## Non-functional requirements

- NFR-1 Answer latency dominated by LLM inference; embedding model is warmed
  after server bind so the first request does not pay model-load cost.
- NFR-2 Cold-start tolerance: the backend binds its port before heavy
  resources load so platform health checks pass.
- NFR-3 Spend bounds: free-tier-friendly models; rate limits make
  unbounded LLM spend structurally impossible for one visitor.
- NFR-4 Privacy: IP addresses are stored only as salted hashes; transcripts
  logging is configurable and off by default for full content.
- NFR-5 Recoverability: knowledge ingestion is idempotent per source file and
  re-runnable from scripts.

## Success measures

- Grounded-answer rate on scripted probes; refusal/handoff rate on
  out-of-scope probes (audit cases TC-16/TC-18/TC-19 track this).
- Share of admin knowledge edits followed by a correct re-embedded answer on
  the next query (playground verifies before saving).
- Visitor question coverage visible in session analytics, driving knowledge
  base updates.

## Scope

In scope: single-operator portfolio agent with text + voice channels, admin
analytics and knowledge operations, documented deployment to Render/Vercel/
Aiven. Out of scope: multi-tenant accounts, world-knowledge QA, video avatar
streaming, model-provider abstraction layers.
