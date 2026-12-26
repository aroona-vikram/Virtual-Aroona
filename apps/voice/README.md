# Virtual Aroona — Voice Service

Python FastAPI WebSocket service providing the real-time audio pipeline for the Virtual Aroona portfolio agent. Built on [Pipecat](https://github.com/pipecat-ai/pipecat) for composable audio frame processing, Deepgram for STT and TTS, and Silero VAD for on-device voice activity detection.

---

## Table of Contents

- [Responsibilities](#responsibilities)
- [Pipecat pipeline architecture](#pipecat-pipeline-architecture)
- [Module reference](#module-reference)
- [Wire protocol](#wire-protocol)
- [Echo guard design](#echo-guard-design)
- [Transcript filtering](#transcript-filtering)
- [Rate limiter](#rate-limiter)
- [System prompt caching](#system-prompt-caching)
- [Session analytics](#session-analytics)
- [Environment variables](#environment-variables)
- [Local development](#local-development)
- [Production deployment](#production-deployment)
- [Tuning guide](#tuning-guide)

---

## Responsibilities

The voice service handles everything related to real-time audio so the NestJS backend's event loop is never burdened with PCM streaming or WebSocket audio management:

- Accept browser WebSocket connections carrying raw 16-bit PCM microphone audio.
- Detect speech and natural pauses using Silero VAD.
- Transcribe speech with Deepgram STT (nova-2) with domain-specific keyword boosting.
- Filter incomplete, filler, noise, and echo fragments before sending to the backend.
- Call the NestJS backend `/chat` endpoint for RAG-grounded answers.
- Synthesize answers to speech with Deepgram TTS (aura-asteria-en).
- Stream raw PCM audio back to the browser for gapless playback.
- Handle mid-sentence interruptions.
- Enforce per-IP and per-session rate limits.
- Log turn analytics to the backend for admin review.

---

## Pipecat pipeline architecture

Each WebSocket connection gets its own isolated Pipecat pipeline. Pipelines are never shared between sessions.

```
WebSocket input (PCM16 frames from browser)
        │
        ▼
┌─────────────────────┐
│  FastAPIWebsocket   │  transport.input()
│  Transport          │  Deserializes binary → InputAudioRawFrame
│                     │  Deserializes JSON  → control frames
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  VADProcessor       │  Silero VAD: detects speech start/stop
│  (SileroVADAnalyzer)│  confidence=0.8, start_secs=0.3, stop_secs=0.4
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│ InterruptionProcessor│  On UserStartedSpeakingFrame:
│                     │  sends OutputTransportMessageUrgentFrame({type:"interrupt"})
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  DeepgramSTTService │  model=nova-2, smart_format, punctuate, numerals
│                     │  endpointing=200ms (server-side silence detection)
│                     │  interim_results=True
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  STTDebugProcessor  │  Logs interim and final transcripts at DEBUG/INFO
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  UserTurnProcessor  │  Converts VAD speech events + transcripts into
│                     │  UserStartedSpeakingFrame / UserStoppedSpeakingFrame
│                     │  MinWordsUserTurnStartStrategy(min_words=2)
│                     │  SpeechTimeoutUserTurnStopStrategy(timeout=0.6s)
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  RateLimitProcessor │  Checks per-session and per-IP turn limits.
│                     │  On breach: speaks limit message, sends EndFrame.
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  BackendChatService │  Echo guard, transcript filtering, smalltalk bypass,
│                     │  HTTP POST to NestJS /chat, handoff detection,
│                     │  turn debouncing (150ms), async turn logging.
└──────────┬──────────┘
           │  TTSSpeakFrame(text=answer)
           ▼
┌─────────────────────┐
│  DeepgramTTSService │  model=aura-asteria-en, PCM16 output at 16 kHz
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  ClientEventsProcessor│  TTSStartedFrame  → {"type":"audio_start","mime":"audio/l16;rate=16000"}
│                     │  OutputAudioRawFrame → byte count accumulation
│                     │  TTSStoppedFrame   → {"type":"audio_end","size":N}
│                     │  InterruptionFrame → {"type":"interrupt"} (urgent)
│                     │  BotStoppedSpeakingFrame → {"type":"status","text":"listening"}
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  FastAPIWebsocket   │  transport.output()
│  Transport          │  Binary: raw PCM16 audio chunks
│                     │  Text:   JSON control messages
└─────────────────────┘
```

### Pipeline task configuration

```python
PipelineTask(
    pipeline,
    params=PipelineParams(
        audio_in_sample_rate=16000,
        audio_out_sample_rate=16000,
        enable_metrics=True,
        enable_usage_metrics=True,
        allow_interruptions=True,
        send_stop_frames=True,
    )
)
```

`allow_interruptions=True` enables Pipecat's built-in cancellation of in-progress TTS generation when `UserStartedSpeakingFrame` propagates downstream.

---

## Module reference

### `server.py`

FastAPI application entry point.

- **`GET /health`** — returns `{ "status": "ok", "rate_limiter": {...stats} }`. The rate limiter stats include concurrent session count, tracked hashed IP counts, and configurable TTL windows.
- **`WS /ws`** — accepts the WebSocket, calls `run_bot(websocket)`, handles `WebSocketDisconnect` and unhandled exceptions cleanly.
- **Lifespan** — calls `init_rate_limiter()` (starts the cleanup task) and `init_analytics()` on startup; calls `cleanup_rate_limiter()` on shutdown.
- CORS middleware is set to `allow_origins=["*"]` — origin restriction for WebSocket connections is enforced at the infrastructure level (Nginx / Render) in production.

---

### `bot.py`

Per-session pipeline factory and entry point called from the `/ws` route.

**Key responsibilities:**
- Rate limit pre-check before accepting the session.
- Async system prompt fetch with module-level cache (TTL: 5 minutes, lock-protected for concurrent startup).
- Constructs all pipeline stages fresh per session (no module-level singletons).
- Queues the greeting `TTSSpeakFrame` in the `on_client_connected` event handler — safe because `queue_frames()` is dequeued only after `StartFrame` has traversed every processor including the TTS connection.
- Triggers `POST /admin/trigger-session-analysis` (fire-and-forget) on session end.

**VAD tuning rationale:**
```python
VADParams(
    confidence=0.8,   # Raised from 0.7 — harder for speaker echo to trigger VAD
    start_secs=0.3,   # Raised from 0.2 — requires more sustained energy
    stop_secs=0.4,    # Unchanged — avoids clipping word endings
    min_volume=0.4,   # Lowered from 0.6 — catches quiet microphones
)
```

---

### `llm_backend.py` — `BackendChatService`

The "LLM stage" of the Pipecat pipeline. Not a `pipecat.services.LLMService` subclass — it is a `FrameProcessor` that calls the NestJS `/chat` endpoint for every turn.

**Turn debouncing:**
Deepgram `endpointing=200ms` coalesces most utterances server-side. `BackendChatService` adds a 150ms debounce window as a safety net for rare split finals. Multiple `TranscriptionFrame` fragments arriving within 150ms are concatenated into a single `_pending_text` before the backend call fires.

**Transcript filtering chain (in order):**
1. Drop if bot is currently speaking (`_bot_speaking`).
2. Drop short fragments (< 8 chars) within the echo grace window (0.8s after bot stops, cleared early by `PlaybackDoneFrame`).
3. Drop if stripped length ≤ 2 or no alphabetic characters.
4. Drop known noise tokens (`{"a", "i", "the", "uh", "um", "ah", "mm"}`). Note: "ai" is intentionally excluded — it is a legitimate word in questions to this assistant.
5. Drop filler-only input (`is_filler_only`).
6. Drop backchannel acknowledgements (`is_backchannel` — "yeah", "ok", "uh-huh", etc.).
7. Drop garbage transcripts (`is_garbage_transcript` — digits only, no letters).
8. Drop incomplete fragments (`is_incomplete_transcript` — "tell me", "what about", dangling prepositions, etc.).

**Smalltalk bypass:**
Before calling the backend, `get_smalltalk_reply()` checks for greeting, farewell, and status-check patterns. Matched patterns are answered locally with a canned response, skipping the HTTP call and RAG pipeline entirely.

**Handoff handling:**
If the backend response includes `needsHandoff: true`, the answer is extended with a direct contact prompt including email and LinkedIn. This is spoken through TTS like any other response.

**Reasoning leak detection:**
`detect_leaked_reasoning()` scans the answer for chain-of-thought patterns. If detected, a safe fallback answer is substituted before TTS.

---

### `processors.py`

Two lightweight `FrameProcessor` subclasses extracted from the main pipeline.

**`RateLimitProcessor`**
Sits between `UserTurnProcessor` and `BackendChatService`. On each `TranscriptionFrame`:
1. Calls `limiter.can_process_turn()` — checks session duration, per-session turn cap, and per-IP daily turn cap.
2. On limit breach: pushes `TTSSpeakFrame(limit_message)` and `EndFrame()` to end the call gracefully with a spoken message.
3. On success: calls `limiter.record_turn()` and passes the frame downstream.
4. Sets `_closing = True` after limit breach — swallows all subsequent frames to prevent double-processing.

**`ClientEventsProcessor`**
Sits between the TTS service and transport output. Converts Pipecat's internal lifecycle frames into the JSON control messages the browser expects:

| Pipecat frame | JSON message sent to browser |
|---|---|
| `TTSStartedFrame` | `{"type":"audio_start","mime":"audio/l16;rate=16000"}` |
| `TTSStoppedFrame` | `{"type":"audio_end","size":N}` |
| `InterruptionFrame` | `{"type":"interrupt"}` (urgent) |
| `BotStoppedSpeakingFrame` | `{"type":"status","text":"listening"}` |

`_audio_bytes_sent` accumulates the total bytes across all `OutputAudioRawFrame` chunks within a TTS stream, reported in `audio_end.size`.

---

### `serializers.py` — `ClientWebSocketSerializer`

Implements `FrameSerializer` to define the wire protocol between the browser and the pipeline:

**Deserialize (browser → pipeline):**
- `bytes` / `bytearray` → `InputAudioRawFrame(audio, sample_rate=16000, num_channels=1)`
- `{"type":"playback_done"}` → `PlaybackDoneFrame()` (sentinel, zero bytes)
- Other JSON → logged, returns `None`

**Serialize (pipeline → browser):**
- `OutputAudioRawFrame` → raw bytes (PCM16)
- `OutputTransportMessageFrame` / `OutputTransportMessageUrgentFrame` → `json.dumps(frame.message)`
- All other frame types → `None` (not sent)

**`PlaybackDoneFrame`**
A `InputAudioRawFrame` subclass carrying zero bytes. It is never forwarded to the STT service. `BackendChatService` watches for it to immediately clear the echo guard (`_bot_stopped_at = 0.0`) rather than waiting for the `ECHO_GRACE_SECONDS` timeout.

---

### `interruption.py` — `InterruptionProcessor`

A single-purpose processor that sits immediately after `VADProcessor` in the pipeline. When `UserStartedSpeakingFrame` arrives, it pushes an urgent transport message downstream:

```python
OutputTransportMessageUrgentFrame(message={"type": "interrupt"})
```

"Urgent" frames bypass the normal output queue and are sent to the browser immediately, ensuring the interrupt signal arrives before any pending audio chunks.

---

### `text_utils.py`

Pure-function transcript filtering and cleanup utilities. No I/O, no state.

| Function | Purpose |
|---|---|
| `is_incomplete_fragment(audio_bytes)` | True if audio duration ≤ 1.5 seconds |
| `is_incomplete_transcript(text)` | True for dangling fragments ("tell me", "what about", possessive-only, etc.) |
| `is_garbage_transcript(text)` | True for digit-only, empty, or no-letter strings |
| `get_smalltalk_reply(text)` | Returns a canned reply for greetings, farewells, status checks, or None |
| `is_filler_only(text)` | True for pure filler utterances (uh, um, ah, mm, hmm) |
| `is_backchannel(text)` | True for short acknowledgements (yeah, ok, right, uh-huh) |
| `detect_leaked_reasoning(text)` | True if the answer contains chain-of-thought patterns |
| `clean_transcript(text)` | Normalizes common STT mishearings (name variants, project names, query patterns) |
| `ensure_complete_sentences(text)` | Truncates at the last sentence-ending punctuation if the text ends mid-sentence |

`clean_transcript` includes domain-specific normalizations:
- Name variants → `"Aroona"` / `"Aroona's"` (aruna, arona, irona, haruna, etc.)
- Project name variants → `"Takaful Bazaar"` (gapple bazaar, carbon bizarre, etc.)
- Common STT query distortions → corrected forms

---

### `rate_limiter.py`

In-memory rate limiter using hashed IPs for privacy compliance.

**Privacy design:**
Raw IP addresses are never stored. The rate-limiting key is `SHA-256(ip + RATE_LIMIT_IP_SALT)[:16]`. The salt is a server-side secret from the environment. Hash entries are automatically expired on configurable TTLs. After expiry, no data linking a visitor to their past usage is retained.

**Configurable limits (all via environment variables):**

| Variable | Default | Meaning |
|---|---|---|
| `SESSIONS_PER_IP_PER_HOUR` | 10 | Max new sessions per hashed IP within the session TTL window |
| `TURNS_PER_IP_PER_DAY` | 200 | Max total turns per hashed IP within the turn TTL window |
| `MAX_CONCURRENT_SESSIONS` | 20 | Global cap on simultaneous active sessions |
| `MAX_SESSION_DURATION_MINUTES` | 15 | Hard per-session time limit |
| `MAX_TURNS_PER_SESSION` | 50 | Hard per-session turn limit |
| `RATE_LIMIT_SESSION_TTL_HOURS` | 1 | How long session entries are retained |
| `RATE_LIMIT_TURN_TTL_HOURS` | 24 | How long turn entries are retained |
| `RATE_LIMIT_IP_SALT` | (required) | Server-side secret for IP hashing |

**Enforcement flow:**
1. `can_start_session(ip)` — checked before accepting WebSocket. Returns `(allowed, error_message)`.
2. `start_session(session_id, ip)` — records session start, increments `concurrent_sessions`.
3. `can_process_turn(session_id, ip)` — checked by `RateLimitProcessor` on every turn.
4. `record_turn(session_id, ip)` — increments turn counters on success.
5. `end_session(session_id)` — decrements `concurrent_sessions`, logs duration and turn count.

A background asyncio task runs every 5 minutes cleaning up expired entries from `ip_sessions` and `ip_turns` dicts.

**Limit messages** are user-friendly and context-appropriate:
- Session limit: "You've reached the session limit. Please wait before starting a new conversation."
- Turn limit: "We've covered a lot of ground… For more detailed discussions, please reach out to me directly via LinkedIn or email."
- Duration limit: "This conversation has reached the 15-minute limit. Thanks for your interest…"

---

### `monitoring.py`

Reusable production helpers. Currently used as utilities; can be wired into the active session lifecycle.

**`VoiceAnalytics`**
Per-session metric tracker:
- `start_session(session_id)` — initializes metric dict.
- `record_turn_success(session_id, latency_ms, stt_ms, llm_ms, tts_ms)` — running average response time.
- `record_turn_failure(session_id, failure_type, error_msg)` — categorized by `stt` / `llm` / `tts`.
- `record_handoff(session_id, reason)` — marks handoff triggered.
- `finalize_session(session_id)` — computes quality score: `no_interaction` / `poor` (>50% failure rate) / `slow` (avg >5s) / `resolved_with_handoff` / `good`.

**`ProductionValidator`**
Static methods for response quality checks:
- `validate_response(text)` — returns `(is_valid, error_reason)`. Checks for empty response, hallucination-pattern phrases, minimum word count, and sentence completion.
- `sanitize_for_speech(text)` — strips markdown and special characters, collapses whitespace, removes repeated periods.

---

### `config.py`

All configuration loaded from `.env`. Constants available to all modules:

```python
DEEPGRAM_API_KEY        # STT and TTS authentication
DEEPGRAM_STT_MODEL      # Default: "nova-2"
DEEPGRAM_TTS_VOICE      # Default: "aura-asteria-en"
DEEPGRAM_TTS_SPEED      # Default: 1.2, clamped to [0.5, 2.0]
CHAT_API_URL            # Default: "http://localhost:3000/chat"
BACKEND_URL             # Default: "http://localhost:3000"
SAMPLE_RATE             # 16000 (fixed — matches Deepgram and Silero requirements)
BYTES_PER_SAMPLE        # 2 (Int16 PCM)
GREETING                # Spoken on first connection
FALLBACK_VOICE_PROMPT   # Used if backend system prompt fetch fails
STT_KEYWORDS            # Deepgram keyword boosting list with weights
```

**STT keyword boosting** (`STT_KEYWORDS`) improves recognition accuracy for domain-specific terms:
- Name: `"Aroona:4.0"`, `"Aroona Vikram:4.0"`, `"Vikram:3.0"`
- Technologies: `"NestJS:3.0"`, `"Pipecat:3.0"`, `"React:2.5"`, `"TypeScript:2.5"`, `"RAG:3.0"`, `"PostgreSQL:3.0"`
- Project: `"Takaful Bazaar:4.5"`, `"conversational AI:3.5"`, `"AI automation:3.5"`
- Query patterns: `"how many years:4.0"`, `"years of experience:4.0"`, `"tell me about:3.0"`

---

## Wire protocol

### Browser → voice service

| Data type | Content | Handled as |
|---|---|---|
| `ArrayBuffer` (binary) | Raw Int16 PCM at 16 kHz, mono, 512-sample chunks | `InputAudioRawFrame` → STT pipeline |
| `{"type":"playback_done"}` | Client audio queue fully drained | `PlaybackDoneFrame` → clears echo guard |
| Other JSON | Control / debug messages | Logged, ignored |

### Voice service → browser

| Data type | Content | When |
|---|---|---|
| `ArrayBuffer` (binary) | Raw Int16 PCM at 16 kHz, mono | Deepgram TTS output chunks |
| `{"type":"audio_start","mime":"audio/l16;rate=16000"}` | TTS stream beginning | `TTSStartedFrame` |
| `{"type":"audio_end","size":N}` | TTS stream complete, total bytes | `TTSStoppedFrame` |
| `{"type":"interrupt"}` | Stop playback immediately | User started speaking mid-response |
| `{"type":"transcription","text":"..."}` | Final STT transcript | After filtering and cleaning |
| `{"type":"text","text":"..."}` | LLM answer text | Before TTS playback begins |
| `{"type":"status","text":"thinking"}` | Processing state indicator | After transcript received |
| `{"type":"status","text":"listening"}` | Ready for input | After bot stops speaking |
| `{"type":"latency","total_ms":N,"llm_ms":N}` | Performance telemetry | After each turn |
| `{"type":"error","text":"..."}` | Error message | Rate limit exceeded, session rejected |

---

## Echo guard design

Preventing the bot from hearing its own TTS output through the microphone requires two coordinated mechanisms:

**Mechanism 1 — Bot-speaking flag:**
- `BotStartedSpeakingFrame` → sets `_bot_speaking = True`. All transcripts are dropped.
- `BotStoppedSpeakingFrame` → sets `_bot_speaking = False`, records `_bot_stopped_at = time.monotonic()`.

**Mechanism 2 — Grace window + playback-done signal:**
- After `BotStoppedSpeakingFrame`, a grace window of `ECHO_GRACE_SECONDS = 0.8` blocks short fragments (< 8 chars) that are almost certainly room reverb or playback lag.
- When the browser sends `{"type":"playback_done"}`, `PlaybackDoneFrame` arrives in the pipeline. `BackendChatService` handles it by setting `_bot_stopped_at = 0.0`, which immediately passes the grace check for the next transcript.
- If `playback_done` never arrives (old client or network issue), the grace window expires naturally after 0.8 seconds.

This two-mechanism design means the echo guard is both robust (no single point of failure) and responsive (clears as soon as the browser confirms audio is done, not on a fixed timer).

---

## Transcript filtering

The full filtering chain applied in `BackendChatService._on_transcript_fragment()`, in order:

```
1. Bot speaking?          → drop (echo protection)
2. Echo grace window?     → drop if < 8 chars (reverb protection)
3. Length ≤ 2 or no alpha → drop (empty/symbol noise)
4. Known noise token?     → drop ("a", "i", "the", "uh", "um", "ah", "mm")
5. Filler only?           → drop ("uh", "um", "hmm" patterns)
6. Backchannel?           → drop ("yeah", "ok", "right", "uh-huh")
7. Garbage transcript?    → drop (digit-only, no letters)
8. Incomplete fragment?   → drop (dangling prepositions, possessives, etc.)
9. Smalltalk?             → answer locally, skip backend
10. Debounce (150ms)      → coalesce split finals into one turn
11. clean_transcript()    → normalize STT mishearings
12. POST /chat            → RAG-grounded answer
```

---

## System prompt caching

The voice system prompt is fetched from the NestJS backend on first connection and cached for 5 minutes (`_PROMPT_TTL_SECONDS = 300`). A `asyncio.Lock` prevents thundering-herd on startup when multiple sessions connect simultaneously.

If the backend fetch fails, `FALLBACK_VOICE_PROMPT` from `config.py` is used immediately — the pipeline is never blocked waiting for a network call.

The cache is module-level (`_PROMPT_CACHE`, `_PROMPT_FETCHED_AT`) so it is shared across all sessions in the same process and survives individual session teardowns.

---

## Session analytics

On session end, `bot.py` fires `trigger_session_analysis()` as a fire-and-forget async task:

```python
async def trigger_session_analysis(session_id: str) -> None:
    async with aiohttp.ClientSession() as http:
        await http.post(
            f"{BACKEND_URL}/admin/trigger-session-analysis",
            json={"sessionId": session_id, "source": "voice"},
            timeout=aiohttp.ClientTimeout(total=2),
        )
```

This signals the backend's `SessionAnalyticsSchedulerService` to analyze the session immediately rather than waiting for the next scheduled cycle. Failures are silently logged — analytics never block or delay session cleanup.

---

## Environment variables

```env
# ── Deepgram ────────────────────────────────────────────────────────────────
DEEPGRAM_API_KEY=...                       # Required
DEEPGRAM_STT_MODEL=nova-2                  # Optional, default: nova-2
DEEPGRAM_TTS_VOICE=aura-asteria-en         # Optional, default: aura-asteria-en
DEEPGRAM_TTS_SPEED=1.2                     # Optional, range 0.5–2.0, default: 1.2

# ── Backend connection ───────────────────────────────────────────────────────
BACKEND_URL=http://localhost:3000          # For /health, /voice/log-turn, /admin/*
CHAT_API_URL=http://localhost:3000/chat    # For answer generation

# ── Server ──────────────────────────────────────────────────────────────────
VOICE_SERVICE_PORT=7860                    # Optional, default: 7860

# ── Rate limiting ────────────────────────────────────────────────────────────
RATE_LIMIT_IP_SALT=<32+ char secret>      # Required — used for IP hashing
SESSIONS_PER_IP_PER_HOUR=10               # Optional, default: 10
TURNS_PER_IP_PER_DAY=200                  # Optional, default: 200
MAX_CONCURRENT_SESSIONS=20                # Optional, default: 20
MAX_SESSION_DURATION_MINUTES=15           # Optional, default: 15
MAX_TURNS_PER_SESSION=50                  # Optional, default: 50
RATE_LIMIT_SESSION_TTL_HOURS=1            # Optional, default: 1
RATE_LIMIT_TURN_TTL_HOURS=24              # Optional, default: 24
```

`RATE_LIMIT_IP_SALT` is required. If not set, the rate limiter logs an error and the hashing is significantly less secure (no salt). Always configure this in production.

---

## Local development

```bash
# Create and activate virtual environment
python -m venv .venv
.venv\Scripts\Activate.ps1    # Windows PowerShell
# source .venv/bin/activate    # macOS / Linux

# Install dependencies
pip install -r requirements.txt

# Configure environment
cp .env.example .env
# Edit .env with your DEEPGRAM_API_KEY, BACKEND_URL, RATE_LIMIT_IP_SALT

# Start the service
python server.py
```

The service starts on `http://localhost:7860` (configurable via `VOICE_SERVICE_PORT`). The WebSocket endpoint is `ws://localhost:7860/ws`. The health endpoint is `http://localhost:7860/health`.

The NestJS backend must be running for answer generation, system prompt fetching, turn logging, and session analysis triggers to work.

**Logging:** Loguru is used throughout. Log level is controlled by the `LOG_LEVEL` environment variable or Uvicorn's `--log-level` flag. Set to `DEBUG` to see per-frame pipeline activity, STT interim transcripts, and echo guard decisions.

---

## Production deployment

Deployed as a separate web service on Render (or any platform supporting Python + WebSocket).

**Key requirements:**
- Python 3.10+
- All environment variables configured in the platform's secret management.
- The service must be reachable from the frontend over `wss://` (WebSocket Secure).
- CORS at the infrastructure level (Nginx, Render's proxy) handles origin restriction — the service itself uses `allow_origins=["*"]` for flexibility.

**Start command:**
```bash
uvicorn server:app --host 0.0.0.0 --port $PORT --log-level info
```

**Health check path:** `GET /health` — Render uses this for liveness probing.

For Docker deployment, `docker-compose.production.yml` at the repository root includes the voice service configuration with the correct `depends_on: backend` ordering.

---

## Tuning guide

### Reducing false VAD triggers (echo, room noise)

Raise `confidence` (0.8 → 0.9) and `start_secs` (0.3 → 0.5) in the `VADParams` in `bot.py`. Higher confidence means the VAD requires more certainty before declaring speech started. Longer `start_secs` requires the energy to be sustained before triggering.

### Reducing clipped word endings

Lower `stop_secs` (0.4 → 0.3) or lower Deepgram `endpointing` (200 → 100). Be cautious — reducing `stop_secs` too much causes the pipeline to fire before the user has finished speaking on slow connections.

### Reducing response latency

The dominant latency components are LLM (typically 300–800ms) and TTS first-audio (100–200ms). Options:
- Use a faster OpenRouter model for voice (`OPENROUTER_VOICE_MODEL`).
- Enable Deepgram TTS WebSocket keep-alive to warm the connection before the first turn.
- Reduce `TURN_DEBOUNCE_SECONDS` from 150ms to 50ms if Deepgram endpointing is reliable in your deployment.

### Increasing/decreasing session limits

All rate limit parameters are configurable via environment variables without code changes. See the [rate limiter](#rate-limiter) section for the full variable list and defaults.
