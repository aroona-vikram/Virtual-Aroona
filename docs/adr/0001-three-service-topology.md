# ADR 0001 — Three-service topology with one shared backend

Status: Accepted

## Context

The product needs a public web UI, a real-time voice channel, and RAG/chat
logic with database access. The voice channel requires Python's audio/
real-time ecosystem (Pipecat, Silero VAD, Deepgram SDKs), while the chat API
and admin surface were built on NestJS. The naive options were a single
polyglot process or two fully independent backends (one per channel).

## Options

1. **Single Node service + separate voice service**, voice calls the Node API
   for answers.
2. **Two independent backends**, each with its own retrieval code and prompt
   handling.
3. **Python-only stack** (FastAPI for everything), rewriting the admin/chat
   surface in Python.

## Decision

Option 1. The voice service is a thin real-time shell: WebSocket transport,
STT/TTS wiring and turn management. Every answer is produced by the backend's
single RAG pipeline (`ChatService.runRag`), invoked with a voice-specific
system prompt and token budget.

## Consequences

- Grounding rules, retrieval tuning and prompt management live in exactly one
  place; an admin-panel prompt edit affects both channels consistently.
- The voice channel adds one HTTPS hop per turn (~tens of milliseconds),
  acceptable next to LLM and TTS latency.
- Deployments multiply (Vercel + two Render services + managed Postgres);
  documented centrally in `docs/SETUP.md`.
- Voice-specific latency work (streaming playback, interruptions) stays local
  to the Python service without leaking into API code.
