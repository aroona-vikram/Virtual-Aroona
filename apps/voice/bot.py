"""Builds and runs one Pipecat pipeline per WebSocket session."""
import asyncio
import ssl
import time

import aiohttp
import certifi
from fastapi import WebSocket
from loguru import logger

from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.frames.frames import (
    Frame,
    InterimTranscriptionFrame,
    TranscriptionFrame,
    TTSSpeakFrame,
)
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineParams, PipelineTask
from pipecat.processors.audio.vad_processor import VADProcessor
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.services.deepgram.stt import DeepgramSTTService, DeepgramSTTSettings
from pipecat.services.deepgram.tts import DeepgramTTSService, DeepgramTTSSettings
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport
from pipecat.audio.filters.rnnoise_filter import RNNoiseFilter
from pipecat.turns.user_start import MinWordsUserTurnStartStrategy
from pipecat.turns.user_stop import SpeechTimeoutUserTurnStopStrategy
from pipecat.turns.user_turn_processor import UserTurnProcessor
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from config import (
    BACKEND_URL,
    DEEPGRAM_API_KEY,
    DEEPGRAM_STT_MODEL,
    DEEPGRAM_TTS_VOICE,
    FALLBACK_VOICE_PROMPT,
    GREETING,
    INTERNAL_API_SECRET,
    SAMPLE_RATE,
)
from llm_backend import BackendChatService
from monitoring import get_analytics
from processors import ClientEventsProcessor, RateLimitProcessor
from rate_limiter import get_rate_limiter, hash_ip_for_rate_limiting
from serializers import ClientWebSocketSerializer
from interruption import InterruptionProcessor
import os
import uuid


# ── Module-level system-prompt cache ─────────────────────────────────────────
# Fetched once at first connection (or after TTL). Removes the blocking HTTP
# round-trip from the per-call hot path that was delaying startup by up to 3s.

_PROMPT_CACHE: str = ""
_PROMPT_FETCHED_AT: float = 0.0
_PROMPT_TTL_SECONDS: float = 300.0   # Refresh every 5 minutes
_PROMPT_LOCK = asyncio.Lock()


async def get_system_prompt() -> str:
    """Return the cached voice system prompt, refreshing if stale."""
    global _PROMPT_CACHE, _PROMPT_FETCHED_AT

    now = time.monotonic()
    if _PROMPT_CACHE and (now - _PROMPT_FETCHED_AT) < _PROMPT_TTL_SECONDS:
        return _PROMPT_CACHE

    async with _PROMPT_LOCK:
        # Re-check after acquiring lock — another coroutine may have refreshed
        now = time.monotonic()
        if _PROMPT_CACHE and (now - _PROMPT_FETCHED_AT) < _PROMPT_TTL_SECONDS:
            return _PROMPT_CACHE

        ssl_ctx = ssl.create_default_context(cafile=certifi.where())
        try:
            async with aiohttp.ClientSession(
                connector=aiohttp.TCPConnector(ssl=ssl_ctx)
            ) as http:
                async with http.get(
                    f"{BACKEND_URL}/admin/voice-system-prompt",
                    timeout=aiohttp.ClientTimeout(total=3),
                ) as resp:
                    if resp.status == 200:
                        prompt = (await resp.json()).get("prompt", "").strip()
                        if prompt:
                            _PROMPT_CACHE = (
                                prompt.replace("\r\n", " ").replace("\n", " ").strip()
                            )
                            _PROMPT_FETCHED_AT = time.monotonic()
                            logger.debug("Voice system prompt refreshed from backend")
                            return _PROMPT_CACHE
        except Exception as exc:
            logger.warning("Cannot fetch voice system prompt: {}", exc)

        # Fall back immediately to hardcoded prompt so pipeline is never blocked
        if not _PROMPT_CACHE:
            _PROMPT_CACHE = FALLBACK_VOICE_PROMPT
            _PROMPT_FETCHED_AT = time.monotonic()

    return _PROMPT_CACHE


# ── VAD warm-up ───────────────────────────────────────────────────────────────
# SileroVADAnalyzer.__init__ builds a fresh onnxruntime.InferenceSession every
# time it's constructed (VAD is fully stateful per-user, so instances can't be
# shared across concurrent sessions — see pipecat issue #3178). But the FIRST
# InferenceSession built in a process also pays one-time costs that later
# instances don't: importing onnxruntime, provider registration, thread-pool
# setup. Call this once at server startup so that tax lands during boot
# instead of during your first live caller's connection. The instance itself
# is discarded — only the process-level warm-up (imports + first ONNX
# session build) is what we're paying for here.
def warm_vad() -> None:
    started = time.monotonic()
    try:
        SileroVADAnalyzer(params=VADParams())
        logger.info(
            "Silero VAD warmed up in {:.2f}s", time.monotonic() - started
        )
    except Exception as exc:
        logger.warning("VAD warm-up failed (non-fatal): {}", exc)


# ── Per-session STT debug processor ──────────────────────────────────────────

class STTDebugProcessor(FrameProcessor):
    """Logs interim and final transcripts. Created fresh per-session."""
    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, InterimTranscriptionFrame):
            logger.debug("[STT INTERIM] {!r}", frame.text)
        elif isinstance(frame, TranscriptionFrame):
            logger.info("[STT FINAL] {!r}", frame.text)
        await self.push_frame(frame, direction)


# ── Session analysis (fire-and-forget) ───────────────────────────────────────

async def trigger_session_analysis(session_id: str) -> None:
    try:
        async with aiohttp.ClientSession() as http:
            await http.post(
                f"{BACKEND_URL}/admin/trigger-session-analysis",
                json={"sessionId": session_id, "source": "voice"},
                headers={"X-Internal-Token": INTERNAL_API_SECRET},
                timeout=aiohttp.ClientTimeout(total=2),
            )
    except Exception as exc:
        logger.debug("Session analysis trigger failed: {}", exc)


# ── Main entry point ──────────────────────────────────────────────────────────

async def run_bot(ws: WebSocket) -> None:
    """Entry point called from the FastAPI /ws route for each new connection."""
    limiter = get_rate_limiter()
    client_ip = ws.client.host if ws.client else "unknown"
    session_id = str(uuid.uuid4())
    ip_hash = hash_ip_for_rate_limiting(
        client_ip, os.environ.get("RATE_LIMIT_IP_SALT", "")
    )[:8]
    start_strategy = MinWordsUserTurnStartStrategy(min_words=2)
    allowed, error = limiter.can_start_session(client_ip)
    if not allowed:
        await ws.send_text('{"type": "error", "text": %r}' % error)
        await ws.close(code=1008, reason="Rate limit exceeded")
        return
    if not limiter.start_session(session_id, client_ip):
        await ws.close(code=1013, reason="Service unavailable")
        return

    analytics = get_analytics()
    if analytics:
        analytics.start_session(session_id)
    logger.info("[{}] Session starting (ip_hash={})", session_id, ip_hash)

    # Prompt from cache — no blocking network call on the hot path
    system_prompt = await get_system_prompt()

    ssl_ctx = ssl.create_default_context(cafile=certifi.where())
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(ssl=ssl_ctx)) as http:

        serializer = ClientWebSocketSerializer(sample_rate=SAMPLE_RATE)
        transport = FastAPIWebsocketTransport(
            websocket=ws,
            params=FastAPIWebsocketParams(
                audio_in_enabled=True,
                audio_in_sample_rate=SAMPLE_RATE,
                audio_out_enabled=True,
                audio_in_filter=None,
                # RNNoiseFilter(),
                audio_out_sample_rate=SAMPLE_RATE,
                add_wav_header=False,
                serializer=serializer,
            ),
        )

        # VAD tuned to reduce false triggers from speaker echo:
        # - confidence raised to 0.8 (was 0.7) — harder for echo to trip
        # - start_secs raised to 0.3 (was 0.2) — require more sustained energy
        # - min_volume lowered to 0.4 (was 0.6) — still catches quiet mics
        # - stop_secs kept at 0.4 — avoids clipping word endings
        vad = VADProcessor(
            vad_analyzer=SileroVADAnalyzer(
                params=VADParams(
                    confidence=0.8,
                    start_secs=0.3,
                    stop_secs=0.4,
                    min_volume=0.4,
                )
            )
        )

        stt = DeepgramSTTService(
            api_key=DEEPGRAM_API_KEY,
            sample_rate=SAMPLE_RATE,
            settings=DeepgramSTTSettings(
                model=DEEPGRAM_STT_MODEL,
                language="en",
                smart_format=True,
                punctuate=True,
                numerals=True,
                interim_results=True,
                # Server-side endpointing: Deepgram fires a finalize after
                # 200ms of silence detected on its end. Works in parallel with
                # Silero VAD for redundant, faster turn detection.
                endpointing=200,
            ),
        )

        # All stages created fresh per-session — no module-level singletons
        stt_debug = STTDebugProcessor()

        # VADProcessor only emits the "proposed" VADUserStartedSpeakingFrame —
        # something still has to turn that (plus the transcript) into a real
        # UserStartedSpeakingFrame/UserStoppedSpeakingFrame and broadcast the
        # actual interruption. Normally an LLMContextAggregatorPair's
        # LLMUserAggregator does this, but BackendChatService isn't a real
        # Pipecat LLMService, so there's no aggregator in this pipeline.
        # UserTurnProcessor is the standalone equivalent for pipelines like
        # this one — it's what makes start_strategy (and everything
        # downstream that listens for UserStartedSpeakingFrame, including
        # InterruptionProcessor and Pipecat's own TTS/LLM cancellation) fire.
        user_turn = UserTurnProcessor(
            user_turn_strategies=UserTurnStrategies(
                start=[start_strategy],
                stop=[SpeechTimeoutUserTurnStopStrategy(user_speech_timeout=0.6)],
            ),
        )
        chat_service = BackendChatService(
            http=http, session_id=session_id, system_prompt=system_prompt
        )
        rate_limit_stage = RateLimitProcessor(
            limiter=limiter, session_id=session_id, client_ip=client_ip
        )

        tts = DeepgramTTSService(
            api_key=DEEPGRAM_API_KEY,
            sample_rate=SAMPLE_RATE,
            settings=DeepgramTTSSettings(
                model=DEEPGRAM_TTS_VOICE,
            ),
        )

        client_events = ClientEventsProcessor()
        interruption = InterruptionProcessor()
        pipeline = Pipeline(
            [
                transport.input(),
                vad,
                interruption,
                stt,
                stt_debug,
                user_turn,
                rate_limit_stage,
                chat_service,
                tts,
                client_events,
                transport.output(),
            ]
        )

        task = PipelineTask(
            pipeline,
            params=PipelineParams(
                audio_in_sample_rate=SAMPLE_RATE,
                audio_out_sample_rate=SAMPLE_RATE,
                enable_metrics=True,
                enable_usage_metrics=True,
                allow_interruptions=True,
                send_stop_frames=True,
            ),
        )

        @transport.event_handler("on_client_connected")
        async def on_client_connected(_transport, _websocket):
            logger.info("[{}] Client connected — queueing greeting", session_id)
            # queue_frames() is safe: the frame is dequeued only AFTER
            # StartFrame has traversed every processor including TTS connect.
            await task.queue_frames(
                [TTSSpeakFrame(text=GREETING, append_to_context=False)]
            )

        @transport.event_handler("on_client_disconnected")
        async def on_client_disconnected(_transport, _websocket):
            logger.info("[{}] Client disconnected", session_id)
            await task.cancel()

        runner = PipelineRunner(handle_sigint=False)
        try:
            await runner.run(task)
        finally:
            limiter.end_session(session_id)
            if analytics:
                analytics.finalize_session(session_id)
            await trigger_session_analysis(session_id)