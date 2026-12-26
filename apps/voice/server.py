"""
Virtual Aroona Voice Service — FastAPI WebSocket server (Pipecat edition).

Endpoints:
  GET  /health  -> { "status": "ok" }
  WS   /ws      -> full-duplex audio bridge (Int16 PCM in, Int16 PCM out)

Startup: initializes the rate limiter + analytics, and warms up the two
things that were adding several seconds of latency to the FIRST call after
boot (or after any idle gap longer than the prompt TTL):
  - the voice system-prompt cache (get_system_prompt())
  - the Silero VAD ONNX runtime (warm_vad())
See bot.py for why each of these is otherwise paid lazily on a live caller's
connection. The greeting itself is still spoken through the normal TTS
service on client connect (see bot.py's on_client_connected handler) — if
you want to shave the greeting's first-audio latency further, look at
Deepgram's TTS websocket keep-alive/warm-connection options.
"""
import os
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from loguru import logger

from bot import get_system_prompt, run_bot, warm_vad
from monitoring import init_analytics
from rate_limiter import cleanup_rate_limiter, get_rate_limiter, init_rate_limiter

env_path = Path(__file__).parent / ".env"
load_dotenv(env_path)

PORT = int(os.environ.get("VOICE_SERVICE_PORT", 7860))


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await init_rate_limiter()
        init_analytics(os.environ.get("BACKEND_URL", "http://localhost:3000"))
        from config import BACKEND_URL, CHAT_API_URL
        logger.info("BACKEND_URL={} CHAT_API_URL={}", BACKEND_URL, CHAT_API_URL)

        # Pay the cold-start costs now, during boot, instead of on the first
        # live caller's connection.
        warm_vad()
        await get_system_prompt()
    except Exception as exc:
        logger.warning("Startup failed (non-fatal): {}", exc)
    yield
    try:
        await cleanup_rate_limiter()
    except Exception as exc:
        logger.warning("Cleanup failed: {}", exc)


app = FastAPI(title="Virtual Aroona Voice Service (Pipecat)", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    limiter = get_rate_limiter()
    return {"status": "ok", "rate_limiter": limiter.get_stats()}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    logger.info("WebSocket accepted")
    try:
        await run_bot(websocket)
    except WebSocketDisconnect:
        logger.info("WebSocket disconnected cleanly")
    except Exception as exc:
        logger.error("Unhandled bot error: {}", exc, exc_info=True)
        try:
            if websocket.client_state.value == 1:  # OPEN
                await websocket.close(code=1011)
        except Exception:
            pass


if __name__ == "__main__":
    logger.info("Starting voice service on port {}", PORT)
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="info")