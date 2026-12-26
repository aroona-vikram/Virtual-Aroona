# Engineering journey

This project started as a private build and was released as a clean public
repository. These are the decisions, mistakes and course corrections that
shaped it.

## Why three services instead of one app

The first cut was a single backend. Voice forced the split: a Python/Pipecat
process owns real-time audio and cannot live inside the NestJS event loop.
Rather than duplicating RAG logic in Python, the voice service calls the
backend's chat pipeline with a voice-specific system prompt and token budget,
so both channels share one knowledge base, one retrieval path and one set of
grounding rules. The cost is an extra network hop per voice turn; the
benefit is that grounding fixes land in one place.

## Cold starts on a free tier

Render's health checks killed the service during model load: the embedding
model loaded at module init, before the port was bound. The fix was lazy
loading — bind the port first, then warm the model in the background after
`app.listen()` returns, with deduplicated concurrent loads. First-request
latency now depends on warm-up timing instead of a 130 MB download, and
deploys stop failing their health checks. ADR: [`adr/0002-embedding-model.md`](adr/0002-embedding-model.md).

## Audio glitches and gapless playback

Streaming TTS chunks played with audible clicks. Two causes: the browser
resampled each 16 kHz chunk independently (its default context runs at
44.1/48 kHz, and the resampler restarts at every chunk boundary), and
playback was chained through `source.onended`, whose JS-callback jitter left
gaps. Fixes: a playback `AudioContext` forced to 16 kHz so chunk data maps
1:1, and scheduling every chunk at an exact `AudioContext` timestamp rather
than chaining callbacks. Interruption handling got a monotonic
playback-generation counter so stale callbacks from a barked-in answer can
never act on the next one. Documented further in
[`voice-phantom-fix.md`](voice-phantom-fix.md).

## Grounding is behavioural, not decorative

The agent's value depends on refusing what it does not know. Retrieval
similarity became a control signal: below-threshold confidence or contact
intent flips the response into a handoff instead of letting the LLM paper
over the gap with plausible text. The live audit initially caught the agent
answering out-of-scope questions; tightening the system prompt and
confidence threshold converted those probes into refusals. Non-reasoning
models were chosen for the voice channel specifically so chain-of-thought
text can never leak into spoken audio.

## Analytics without slowing the visitor

Every answer is logged and later summarised, but none of that sits on the
user's request path: conversation writes are fire-and-forget, and session
summarisation runs in a scheduled job with a concurrency cap and retry budget
so a burst of finished sessions cannot exhaust the database pool or the LLM
budget.

## Security pass before publishing

Preparing the public release changed the code, not just the files: an
internal trigger endpoint was called by the browser with a `NEXT_PUBLIC_`
"secret" — anything `NEXT_PUBLIC_` ships in the client bundle. The call moved
server-side (the voice service authenticates with a shared server-to-server
token; chat sessions rely on the scheduler), admin login switched to
timing-safe digest comparison, message lists got stable React keys, and
hard-coded production URLs in scripts became parameters. Every credential
that had ever touched the private history was rotated.

## What I would do differently

- Treat `.env` files as compromised by default: keep only `.env.example`
  templates in the tree and inject everything from hosting consoles from day
  one, instead of cleaning up history later.
- Extract retrieval ranking into a pure, unit-tested function early; the
  live probes caught behaviour, but tests would have been cheaper.
- Add streaming responses and per-answer feedback from the start; both are
  cheap early and expensive to retrofit.

## Release discipline

The public repository was created from a clean export of the final tree
(`git archive`) rather than by flipping visibility on the private repo, so no
historical commits, PRs or issue logs could leak. The private original, its
full history and the personal knowledge base remain in local-only storage;
the public repo carries only placeholder templates and a fictional sample
knowledge base. ADR: [`adr/0005-public-release-strategy.md`](adr/0005-public-release-strategy.md).
