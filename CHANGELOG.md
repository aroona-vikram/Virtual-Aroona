# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-12-26

First public release. The project was developed in a private repository and
published as a fresh repository with a clean, credential-free history; the
engineering history and audit trail are summarised in `docs/JOURNEY.md` and
`docs/AUDIT.md`.

### Added
- Public portfolio agent: Next.js 16 web app with chat, voice and demo pages.
- NestJS 11 backend implementing the RAG pipeline (pgvector retrieval with
  relevance filtering), handoff capture, session analytics with an LLM-based
  background summariser, and a cookie-guarded admin API.
- Python/Pipecat voice service: WebSocket transport, Deepgram STT/TTS with
  streaming PCM playback, barge-in interruption handling and rate limiting.
- Admin panel: analytics, session analytics, knowledge-base CRUD with live
  re-embedding, data sources, handoff review, prompt editing and a RAG
  playground.
- Operational scripts: schema bootstrap, knowledge ingestion and
  re-ingestion, prompt updates, RAG diagnostics.
- Documentation set: vision, PRD, architecture, setup, API reference,
  testing strategy, roadmap, engineering journey, audit summary and five
  architecture decision records.

### Security
- Removed browser-held internal API secret; session-analysis triggering is
  now server-to-server only.
- Timing-safe admin password verification.
- Placeholder-only `.env.example` templates across all three apps; secrets
  rotated prior to publication.
