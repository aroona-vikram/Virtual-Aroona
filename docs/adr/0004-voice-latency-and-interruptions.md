# ADR 0004 — Voice latency: audio-clock scheduling and non-reasoning models

Status: Accepted

## Context

The voice channel streams Deepgram TTS as raw PCM16 chunks to the browser and
must support barge-in (the visitor interrupts mid-answer). Initial playback
had audible clicks and gaps, and reasoning-capable LLMs risked emitting
chain-of-thought text into spoken audio.

## Options considered

1. Browser-default audio contexts with per-chunk decode and `onended`
   chaining (the original implementation).
2. Forced-rate playback context plus callback chaining only.
3. Forced 16 kHz playback context, exact audio-clock scheduling per chunk,
   generation-counter invalidation for interruptions.

## Decision

Option 3, plus a small non-reasoning LLM for voice turns
(`llama-3.1-8b-instruct` class) while the text channel keeps a
reasoning-quality chat model.

## Consequences

- Gapless playback: chunks are scheduled at precise `AudioContext`
  timestamps; JS-callback jitter can no longer introduce inter-chunk gaps,
  and matched sample rates eliminate per-chunk resampling artifacts.
- Barge-in is safe: interrupting bumps a playback generation counter, so
  late `onended` handlers from the cancelled answer cannot release the mic
  or mark playback done for the next answer.
- Voice answers stay short and spoken-natural; reasoning-heavy answers are
  unnecessary for two-to-three-sentence spoken replies, and their absence
  removes an entire class of leak.
- Two model tiers must be configured and monitored; both remain behind one
  OpenRouter integration.
