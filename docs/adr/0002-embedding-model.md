# ADR 0002 — In-process bge-small embeddings

Status: Accepted

## Context

RAG needs query and document embeddings on every turn. Options: call a hosted
embedding API, run a self-hosted inference server, or load a small model
in-process in the NestJS API.

## Options

1. Hosted embedding API (e.g. a commercial embeddings endpoint).
2. Separate embedding microservice with GPU/CPU capacity.
3. `Xenova/bge-small-en-v1.5` (384 dims) loaded in-process via
   `@huggingface/transformers`.

## Decision

Option 3, with lazy loading: the model is *not* loaded at module init. The
server binds its port first, then a background warm-up runs after
`app.listen()`; concurrent loads are deduplicated through a shared promise.

## Consequences

- No per-call embedding cost and no extra network hop; free-tier friendly.
- Cold starts stay healthy: platform health checks pass in seconds regardless
  of model load time; first requests may pay warm-up cost only if they beat
  the warm-up.
- A smaller embedding model gives weaker raw similarity signal than large
  API models; compensated by metadata-aware re-ranking (title/keyword and
  question-type boosts) on top of cosine retrieval — and monitored by
  `scripts/diagnose-rag.js`.
- Memory footprint (~130 MB model) is permanently resident in the API
  process; acceptable at this traffic level, would need revisiting for
  horizontal scaling.
