from loguru import logger
from pipecat.frames.frames import (
    Frame,
    UserStartedSpeakingFrame,
    OutputTransportMessageUrgentFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor


class InterruptionProcessor(FrameProcessor):
    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, UserStartedSpeakingFrame):
            logger.info("User started speaking — interrupting playback")

            await self.push_frame(
                OutputTransportMessageUrgentFrame(
                    message={"type": "interrupt"}
                ),
                FrameDirection.DOWNSTREAM,
            )

        await self.push_frame(frame, direction)