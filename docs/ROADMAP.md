# Roadmap

## Done

- Text chat with grounded RAG answers, inline sources, session persistence
  in the browser.
- Handoff flow on low retrieval confidence or explicit contact intent, with
  persisted submissions and admin review.
- Voice channel: Pipecat WebSocket agent, Deepgram STT/TTS, streaming PCM
  playback, barge-in interruption, rate limiting and turn/session telemetry.
- Session analytics: fire-and-forget conversation logging, inactive-session
  detection, bounded-concurrency LLM summarisation, admin views.
- Admin panel: analytics, knowledge CRUD with per-chunk re-embedding and
  per-source atomic deletion, prompt management, RAG playground.
- Idempotent schema bootstrap and operational scripts (ingest, re-ingest,
  prompt updates, diagnostics).
- Security hardening pass from the live audit (see [`AUDIT.md`](AUDIT.md)).

## Next

- Unit tests for retrieval ranking as a pure function; scripted WebSocket
  client for the voice path in CI-gated form.
- Replace the single admin password with hashed credentials and per-operator
  accounts; add MFA as an option.
- Per-question analytics surfaced in the admin panel to guide knowledge-base
  edits (top unanswered/low-confidence questions).
- Streaming chat responses (token-level) to cut time-to-first-answer.
- Retrieval quality: chunk-size experiments and hybrid keyword+vector search
  to replace parts of the hand-rolled relevance boosting.

## Later

- Additional voice personas ( selectable language/accent) and multilingual
  knowledge base.
- Structured visitor feedback loop (thumbs up/down per answer) feeding an
  offline evaluation set.
- Self-hosted model option (local embeddings already in-process; extend to a
  self-hosted LLM endpoint) for fully private deployments.
- Cost/latency dashboard correlating LLM spend with session outcomes.
