"""BackendChatService: the "LLM" stage of the pipeline.

This is NOT a pipecat LLMService subclass — every turn is answered by the
NestJS backend's RAG /chat endpoint. TTSSpeakFrame is Pipecat's mechanism
for "speak this exact, already-formed text."

Echo guard design
-----------------
The echo guard prevents the bot from hearing its own TTS output through the
microphone.  Two mechanisms work together:

1. BotStartedSpeakingFrame / BotStoppedSpeakingFrame  — set _bot_speaking.
   All transcripts arriving while _bot_speaking is True are dropped.

2. PlaybackDoneFrame (from serializers.py) — the client sends playback_done
   when the Web Audio queue is fully drained.  We treat that as the true end
   of echo risk and clear _bot_stopped_at immediately, allowing the user to
   speak without waiting for ECHO_GRACE_SECONDS.  If playback_done never
   arrives (e.g. old client), the grace period still expires naturally.
"""
import asyncio
import time

import aiohttp
from loguru import logger
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    Frame,
    OutputTransportMessageFrame,
    TranscriptionFrame,
    TTSSpeakFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from config import BACKEND_URL, CHAT_API_URL
from monitoring import get_analytics
from serializers import PlaybackDoneFrame
from text_utils import (
    clean_transcript,
    detect_leaked_reasoning,
    ensure_complete_sentences,
    get_smalltalk_reply,
    is_backchannel,
    is_filler_only,
    is_garbage_transcript,
    is_incomplete_transcript,
)


class BackendChatService(FrameProcessor):
    # How long to wait after the last TranscriptionFrame before firing the
    # backend call.  Deepgram endpointing=200ms already coalesces the turn
    # server-side, so this is just a safety net for rare split finals.
    TURN_DEBOUNCE_SECONDS = 0.15

    # Maximum time to block transcripts after BotStoppedSpeakingFrame.
    # PlaybackDoneFrame will clear this early when the client confirms it
    # has finished playing, so this only applies when that signal is absent.
    ECHO_GRACE_SECONDS = 0.8

    def __init__(self, http: aiohttp.ClientSession, session_id: str, system_prompt: str):
        super().__init__()
        self._http = http
        self._session_id = session_id
        self._system_prompt = system_prompt
        self._history: list[dict] = []
        self._bot_speaking = False
        self._bot_stopped_at: float = 0.0
        self._playback_done = False        # True once client confirms audio finished
        self._pending_text = ""
        self._debounce_task: asyncio.Task | None = None

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, BotStartedSpeakingFrame):
            self._bot_speaking = True
            self._playback_done = False
            # Discard any pending turn triggered during the bot's previous response
            if self._debounce_task:
                self._debounce_task.cancel()
            self._pending_text = ""

        elif isinstance(frame, BotStoppedSpeakingFrame):
            # TTS finished sending — start the grace timer.
            # PlaybackDoneFrame from the client will clear it early.
            self._bot_speaking = False
            self._bot_stopped_at = time.monotonic()

        elif isinstance(frame, PlaybackDoneFrame):
            # Client's Web Audio queue is fully drained — echo risk is gone.
            # Reset bot_stopped_at to the distant past so the grace check
            # passes immediately on the next transcript.
            self._playback_done = True
            self._bot_stopped_at = 0.0
            logger.debug("[{}] playback_done — echo guard cleared", self._session_id)
            return  # zero-byte frame, do not forward

        elif isinstance(frame, TranscriptionFrame) and frame.text.strip():
            await self._on_transcript_fragment(frame.text)

        await self.push_frame(frame, direction)

    # ── Transcript filtering ──────────────────────────────────────────────

    async def _on_transcript_fragment(self, raw_text: str):
        # Drop everything while bot is actively producing TTS audio
        if self._bot_speaking:
            logger.debug("[{}] Dropped (bot speaking): {!r}", self._session_id, raw_text)
            return

        # Grace window after bot stops — covers room reverb and client
        # playback lag.  Cleared early by PlaybackDoneFrame.
        since_stopped = time.monotonic() - self._bot_stopped_at
        if since_stopped < self.ECHO_GRACE_SECONDS:
            # Only drop very short fragments that are almost certainly echo
            if len(raw_text.strip()) < 8:
                logger.debug(
                    "[{}] Dropped (echo grace {:.2f}s): {!r}",
                    self._session_id, since_stopped, raw_text,
                )
                return

        # Drop empty / symbol-only noise
        stripped = raw_text.strip()
        if len(stripped) <= 2 or not any(c.isalpha() for c in stripped):
            logger.debug("[{}] Dropped (too short/no letters): {!r}", self._session_id, raw_text)
            return

        # NOTE: "ai" is intentionally NOT in this list — "AI" is a common
        # legitimate word in questions to this assistant.  Only truly
        # monosyllabic noise tokens are filtered here.
        noise_tokens = {"a", "i", "the", "uh", "um", "ah", "mm"}
        if stripped.lower() in noise_tokens:
            logger.debug("[{}] Dropped (noise token): {!r}", self._session_id, raw_text)
            return

        if is_filler_only(raw_text) or is_backchannel(raw_text):
            return

        # Reject garbage (digits-only, empty, no letters)
        if is_garbage_transcript(raw_text):
            logger.debug("[{}] Dropped (garbage): {!r}", self._session_id, raw_text)
            return

        # Reject clearly incomplete fragments ("tell me", "what about", etc.)
        # so they don't fire a backend call that returns a nonsensical answer.
        if is_incomplete_transcript(raw_text):
            logger.debug("[{}] Dropped (incomplete): {!r}", self._session_id, raw_text)
            return

        # Coalesce fragments within the debounce window into a single turn
        self._pending_text = f"{self._pending_text} {raw_text}".strip()
        if self._debounce_task:
            self._debounce_task.cancel()
        self._debounce_task = asyncio.create_task(self._debounced_turn())

    async def _debounced_turn(self):
        try:
            await asyncio.sleep(self.TURN_DEBOUNCE_SECONDS)
        except asyncio.CancelledError:
            return
        text, self._pending_text = self._pending_text, ""
        if text:
            await self._process_turn(text)

    # ── Turn processing ───────────────────────────────────────────────────

    async def _process_turn(self, raw_text: str):
        transcript = clean_transcript(raw_text)
        logger.info("[{}] Processing turn: {!r}", self._session_id, transcript)
        await self._notify({"type": "transcription", "text": transcript})
        await self._notify({"type": "status", "text": "thinking"})

        started = time.perf_counter()
        smalltalk = get_smalltalk_reply(transcript)
        handoff_needed, handoff_reason, llm_ms = False, None, 0

        if smalltalk:
            answer = smalltalk
            self._history.append({"question": transcript, "answer": answer})
            del self._history[:-10]
        else:
            llm_started = time.perf_counter()
            response = await self._call_chat(transcript)
            llm_ms = int((time.perf_counter() - llm_started) * 1000)
            logger.debug("[{}] Backend responded in {}ms", self._session_id, llm_ms)

            if not response:
                analytics = get_analytics()
                if analytics:
                    analytics.record_turn_failure(self._session_id, "llm", "Backend /chat failed")
                fallback = (
                    "Sorry, I'm having trouble reaching my knowledge base right now. "
                    "Please try again in a moment."
                )
                await self._notify({"type": "text", "text": fallback})
                await self.push_frame(TTSSpeakFrame(text=fallback, append_to_context=False))
                return

            answer = response.get("answer", "").strip() if isinstance(response, dict) else str(response).strip()
            handoff_needed = response.get("needsHandoff", False) if isinstance(response, dict) else False
            handoff_reason = response.get("handoffReason") if isinstance(response, dict) else None

            if detect_leaked_reasoning(answer):
                answer = (
                    "I don't have those specific details in my knowledge base. "
                    "Please contact Aroona directly for that information."
                )
            answer = ensure_complete_sentences(answer)
            if handoff_needed:
                answer += (
                    " Let me connect you with Aroona directly for more detailed information. "
                    "You can reach her at aroonavikram@gmail.com or on LinkedIn."
                )

            self._history.append({"question": transcript, "answer": answer})
            del self._history[:-10]

        await self._notify({"type": "text", "text": answer})
        logger.debug("[{}] Sending to TTS: {!r}", self._session_id, answer[:100])
        await self.push_frame(TTSSpeakFrame(text=answer, append_to_context=False))

        total_ms = int((time.perf_counter() - started) * 1000)
        analytics = get_analytics()
        if analytics:
            analytics.record_turn_success(self._session_id, total_ms, 0, llm_ms, 0)
            if handoff_needed:
                analytics.record_handoff(self._session_id, handoff_reason or "unspecified")
        await self._notify({"type": "latency", "total_ms": total_ms, "llm_ms": llm_ms})

        if not smalltalk:
            asyncio.create_task(self._log_turn(transcript, answer, total_ms, llm_ms))

    # ── Backend calls ─────────────────────────────────────────────────────

    async def _call_chat(self, question: str):
        try:
            payload = {"question": question, "sessionId": self._session_id}
            if self._history:
                payload["conversationHistory"] = self._history
            headers = {"X-Voice-System-Prompt": self._system_prompt, "X-Source": "voice"}
            async with self._http.post(
                CHAT_API_URL,
                json=payload,
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=60),
            ) as resp:
                if resp.status != 200:
                    body = await resp.text()
                    logger.warning(
                        "[{}] /chat returned HTTP {}: {}",
                        self._session_id, resp.status, body[:500],
                    )
                    return None
                return await resp.json()
        except Exception as exc:
            logger.warning(
                "[{}] /chat raised {}: {}", self._session_id, type(exc).__name__, exc,
            )
            return None

    async def _log_turn(self, question: str, answer: str, latency_ms: int, llm_ms: int):
        try:
            async with self._http.post(
                f"{BACKEND_URL}/voice/log-turn",
                json={
                    "session_id": self._session_id,
                    "question": question,
                    "answer": answer,
                    "latency_ms": latency_ms,
                    "llm_ms": llm_ms,
                },
                timeout=aiohttp.ClientTimeout(total=5),
            ) as resp:
                if resp.status != 201:
                    logger.warning("log-turn returned {}", resp.status)
        except Exception as exc:
            logger.warning("log-turn error: {}", exc)

    async def _notify(self, payload: dict):
        """Emit a client-facing JSON event."""
        await self.push_frame(OutputTransportMessageFrame(message=payload))
