"""Two small pipeline stages that used to be tangled into bot.py/turn.py.

RateLimitProcessor   - sits between STT and BackendChatService. Enforces
                        the existing per-session / per-IP turn caps from
                        rate_limiter.py. On breach, speaks the limit
                        message and ends the pipeline instead of handing
                        the transcript to the backend.

ClientEventsProcessor - sits between TTS and the transport output. Turns
                        TTS lifecycle + interruption frames into the
                        audio_start / audio_end / status / interrupt JSON
                        events the frontend already expects (see
                        serializers.py for the wire shapes).
"""
from loguru import logger
from pipecat.frames.frames import (
    BotStoppedSpeakingFrame,
    EndFrame,
    Frame,
    InterruptionFrame,
    OutputAudioRawFrame,
    OutputTransportMessageFrame,
    OutputTransportMessageUrgentFrame,
    TranscriptionFrame,
    TTSSpeakFrame,
    TTSStartedFrame,
    TTSStoppedFrame,
    UserStartedSpeakingFrame,
    UserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from config import SAMPLE_RATE
from rate_limiter import RateLimiter


class RateLimitProcessor(FrameProcessor):
    def __init__(self, limiter: RateLimiter, session_id: str, client_ip: str):
        super().__init__()
        self._limiter = limiter
        self._session_id = session_id
        self._client_ip = client_ip
        self._closing = False

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if self._closing:
            return  # swallow anything else once we've decided to end the call

        if isinstance(frame, TranscriptionFrame) and frame.text.strip():
            can_continue, limit_message = self._limiter.can_process_turn(self._session_id, self._client_ip)
            if not can_continue:
                self._closing = True
                logger.info("[{}] Turn limit reached: {}", self._session_id, limit_message)
                await self.push_frame(TTSSpeakFrame(text=limit_message, append_to_context=False))
                await self.push_frame(EndFrame())
                return
            if not self._limiter.record_turn(self._session_id, self._client_ip):
                return  # drop silently, same as the old bot.py behaviour

        await self.push_frame(frame, direction)


class ClientEventsProcessor(FrameProcessor):
    def __init__(self):
        super().__init__()
        self._audio_bytes_sent = 0

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        # Handle user speech events for better interruption feedback
        if isinstance(frame, UserStartedSpeakingFrame):
            logger.debug("User started speaking - interruption may occur")
            # Could notify client of user speech detection if needed
        elif isinstance(frame, UserStoppedSpeakingFrame):
            logger.debug("User stopped speaking")
        elif isinstance(frame, TTSStartedFrame):
            self._audio_bytes_sent = 0
            await self.push_frame(
                OutputTransportMessageFrame(
                    message={"type": "audio_start", "mime": f"audio/l16;rate={SAMPLE_RATE}"}
                )
            )
        elif isinstance(frame, OutputAudioRawFrame):
            self._audio_bytes_sent += len(frame.audio)
        elif isinstance(frame, TTSStoppedFrame):
            await self.push_frame(
                OutputTransportMessageFrame(message={"type": "audio_end", "size": self._audio_bytes_sent})
            )
        elif isinstance(frame, InterruptionFrame):
            logger.info("Interruption detected - sending to client")
            await self.push_frame(OutputTransportMessageUrgentFrame(message={"type": "interrupt"}))
        elif isinstance(frame, BotStoppedSpeakingFrame):
            await self.push_frame(OutputTransportMessageFrame(message={"type": "status", "text": "listening"}))

        await self.push_frame(frame, direction)