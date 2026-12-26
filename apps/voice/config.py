"""Configuration and shared constants for the voice service."""
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

DEEPGRAM_API_KEY = os.environ["DEEPGRAM_API_KEY"]
DEEPGRAM_STT_MODEL = os.environ.get("DEEPGRAM_STT_MODEL", "nova-2")
DEEPGRAM_TTS_VOICE = os.environ.get("DEEPGRAM_TTS_VOICE", "aura-asteria-en")

try:
    DEEPGRAM_TTS_SPEED = min(max(float(os.environ.get("DEEPGRAM_TTS_SPEED", "1.2")), 0.5), 2.0)
except ValueError:
    DEEPGRAM_TTS_SPEED = 1.2

CHAT_API_URL = os.environ.get("CHAT_API_URL", "http://localhost:3000/chat")
BACKEND_URL = os.environ.get("BACKEND_URL", "http://localhost:3000")
# Shared secret for the backend's internal session-analysis endpoint.
# Server-side only — never exposed to browser clients.
INTERNAL_API_SECRET = os.environ.get("INTERNAL_API_SECRET", "")

SAMPLE_RATE = 16000
BYTES_PER_SAMPLE = 2

# NOTE: SILERO_CHUNK_*, SILENCE_FRAMES_TO_COMMIT, MIN_UTTERANCE_BYTES,
# CONTINUATION_GRACE_FRAMES and POST_PLAYBACK_MUTE_SECS from the old
# hand-rolled VADAccumulator are gone on purpose. Pipecat's transport VAD
# analyzer + DeepgramSTTService's own utterance/end-pointing now do that
# job. See vad settings in bot.py if you need to retune sensitivity.

GREETING = (
    "Hi, I'm Aroona Vikram, a Full-Stack Software Engineer. "
    "I specialize in AI automation and building scalable applications. "
    "What would you like to know about my experience?"
)

FALLBACK_VOICE_PROMPT = (
    "You are Aroona Vikram, a Full-Stack Software Engineer, speaking naturally in first person. "
    "Answer questions conversationally using ONLY the provided context from the knowledge base. "
    "Keep responses concise (2-3 sentences) and natural, as if speaking to someone in person. "
    "If information isn't in the context, say: 'I don't have those specific details. "
    "Feel free to reach out to me directly for more information.' "
    "Never use bullet points, markdown, or lists. Speak naturally and professionally."
)

# Deepgram "keywords" boosting (same syntax as before: "term:weight").
STT_KEYWORDS = [
    "Aroona:4.0", "Aroona's:4.0", "Aroona Vikram:4.0", "Vikram:3.0",
    "expertise:3.0", "experience:3.5", "skills:2.5", "projects:2.5",
    "conversational AI:3.5", "AI automation:3.5", "Takaful Bazaar:4.5",
    "NestJS:3.0", "Pipecat:3.0", "Next.js:3.0", "frontend:2.0", "backend:2.0",
    "RAG:3.0", "PostgreSQL:3.0", "React:2.5", "TypeScript:2.5", "JavaScript:2.5",
    "Germany:2.5", "Dubai:2.5", "Karachi:2.5", "Pakistan:3.0",
    "tell me about:3.0", "what does:2.5", "how many years:4.0", "years of experience:4.0",
    "currently work:3.0", "working at:3.0", "what is:2.5", "can you tell:3.0",
]