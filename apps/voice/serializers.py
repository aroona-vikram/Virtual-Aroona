"""Wire protocol between the browser client and the Pipecat pipeline.

Incoming from client:
  - binary frames         -> raw PCM16 mic audio
  - {"type":"playback_done"} -> client finished playing bot audio; ends echo guard
  - other text frames     -> logged only

Outgoing to client:
  {"type": "status", "text": "listening" | "thinking"}
  {"type": "transcription", "text": "..."}
  {"type": "text", "text": "..."}
  {"type": "audio_start", "mime": "audio/l16;rate=<sample_rate>"}
  <binary PCM16 chunks>
  {"type": "audio_end", "size": N}
  {"type": "interrupt"}
  {"type": "latency", ...}
  {"type": "error", "text": "..."}
"""
import json

from loguru import logger
from pipecat.frames.frames import (
    Frame,
    InputAudioRawFrame,
    OutputAudioRawFrame,
    OutputTransportMessageFrame,
    OutputTransportMessageUrgentFrame,
    StartFrame,
    UserStartedSpeakingFrame,
)
from pipecat.serializers.base_serializer import FrameSerializer


class PlaybackDoneFrame(InputAudioRawFrame):
    """Sentinel frame: client finished playing bot audio.

    Carries zero audio bytes — it is never forwarded to the STT service.
    BackendChatService watches for this to clear its echo guard immediately
    instead of waiting for the fixed ECHO_GRACE_SECONDS timeout.
    """
    def __init__(self):
        super().__init__(audio=b"", sample_rate=16000, num_channels=1)


class ClientWebSocketSerializer(FrameSerializer):
    """Serializes pipeline frames to/from the browser wire format."""

    def __init__(self, sample_rate: int = 16000):
        super().__init__()
        self._in_sample_rate = sample_rate

    async def setup(self, frame: StartFrame):
        self._in_sample_rate = frame.audio_in_sample_rate or self._in_sample_rate

    async def serialize(self, frame: Frame) -> str | bytes | None:
        if isinstance(frame, OutputAudioRawFrame):
            return frame.audio

        if isinstance(frame, (OutputTransportMessageFrame, OutputTransportMessageUrgentFrame)):
            if self.should_ignore_frame(frame):
                return None
            return json.dumps(frame.message)

        return None

    async def deserialize(self, data: str | bytes) -> Frame | None:
        if isinstance(data, (bytes, bytearray)):
            return InputAudioRawFrame(
                audio=bytes(data),
                sample_rate=self._in_sample_rate,
                num_channels=1,
            )
        try:
            msg = json.loads(data)
            msg_type = msg.get("type") if isinstance(msg, dict) else None
            if msg_type == "playback_done":
                # Client finished playing — immediately end the echo guard window
                logger.debug("playback_done received — clearing echo guard")
                return PlaybackDoneFrame()
            logger.debug("Client control message: {}", msg)
        except (TypeError, json.JSONDecodeError):
            logger.debug("Ignoring malformed client control message")
        return None
