"""Transcript cleanup, small-talk, and response safety rules."""
import re
from loguru import logger
from config import BYTES_PER_SAMPLE, SAMPLE_RATE

_SMALLTALK = [
    (r"^\s*(hi+|hey+|hello+|howdy|yo)\s*[.!]?\s*$", "Hello! I'm Aroona Vikram. I can share details about my technical expertise, projects, and professional experience. What would you like to know?"),
    (r"^\s*(how are you|how're you doing|how is it going)\s*[.?]?\s*$", "I'm doing great, thank you! I'm excited to talk about my work as a senior software engineer specializing in AI automation. What specific areas interest you?"),
    (r"^\s*(thanks?|thank you|thx|cheers)\s*[.!]?\s*$", "You're welcome! Feel free to ask about any other aspects of my professional experience or technical skills."),
    (r"^\s*(bye+|goodbye|see you|talk later|take care)\s*[.!]?\s*$", "Thank you for your interest in my profile. Please feel free to reach out anytime for more detailed discussions."),
    (r"^\s*(am i (audible|heard)|can you hear me|is this working)\s*[.?]?\s*$", "Yes, I can hear you perfectly. I'm ready to discuss my qualifications and technical expertise."),
]
_FILLER_DISCARD = re.compile(r"^\s*(uh+|um+|ah+|mm+|hmm+|hm+|err+|uhh+|umm+|ahh+|oh+)\s*[.,!?]?\s*$", re.I)
_BACKCHANNEL = re.compile(r"^\s*(yeah|yes|yep|yup|right|okay|ok|sure|mhm|mm-hm|uh-huh|uh huh|i see)\s*[.!?]?\s*$", re.I)

def is_incomplete_fragment(audio_bytes: bytes) -> bool:
    return len(audio_bytes) / (SAMPLE_RATE * BYTES_PER_SAMPLE) <= 1.5

def is_incomplete_transcript(text: str) -> bool:
    lower = text.lower().strip()
    words = lower.split()
    if re.match(r"^(aroona|aruna|owner)'?s?$", lower): return True
    if re.search(r"\b\w+'s\s*$", lower) and not re.match(r"^(it's|that's|this is|here's)", lower): return True
    if re.search(r"\b(about|for|with|in|on|at|to|from)\s*$", lower): return True
    if len(words) <= 2 and re.match(r"^(what|how|where|when|who|why|tell)\b", lower):
        return lower not in {"what?", "how?", "why?", "when?", "where?", "who?"}
    return any(re.search(pattern, lower) for pattern in (r"^tell me\s*$", r"^what about\s*$", r"^how about\s*$", r"^i want to know\s*$"))

def is_garbage_transcript(text: str) -> bool:
    stripped = text.strip()
    return bool(re.fullmatch(r"\d+", stripped) or len(stripped) <= 1 or not re.search(r"[a-zA-Z]", stripped))

def get_smalltalk_reply(text: str) -> str | None:
    for pattern, reply in _SMALLTALK:
        if re.match(pattern, text, re.I): return reply
    return None

def is_filler_only(text: str) -> bool:
    return bool(_FILLER_DISCARD.match(text.strip()))

def is_backchannel(text: str) -> bool:
    """Return true for a short acknowledgement that should not seize the turn."""
    return bool(_BACKCHANNEL.match(text.strip()))

def detect_leaked_reasoning(text: str) -> bool:
    if not text or len(text.strip()) < 10: return False
    lower = text.lower().strip()
    starters = (r"^(we need to|let's|so we|first,?\s+(we|let me|i'll))", r"^(the context (includes?|says?|mentions?|indicates?))", r"^(looking at|based on the|from the context)", r"^(i need to|let me think|i should)", r"^(according to the provided)")
    if any(re.search(pattern, lower) for pattern in starters): return True
    return len(text.split()) > 200 or bool(re.search(r"<(think|reasoning|internal)", lower))

def clean_transcript(text: str) -> str:
    cleaned = text.strip()
    replacements = [
        (r"\b(?:I will not have|I will not|I don't have|I do not have)\b", "Aroona have"),
        (r"\bhow\s+how\s+many\s+years\b", "how many years"),
        (r"^(?:me\s+about|bout)\b", "Tell me about"),
        (r"\b(?:me\s+expertise|my\s+expertise)\b", "your expertise"),
        (r"\b(?:owner's|aruna's|arona's|irona's|haruna's|eruna's|arena's|roona's)\b", "Aroona's"),
        (r"\b(?:owner|aruna|arona|irona|haruna|eruna|roona|arena)\b", "Aroona"),
        (r"\b(?:gapple\s+bazaar|apple\s+bazaar|tackle\s+bazaar|take\s+full\s+bazaar|takaful\s+bazar|takeful\s+bazaar|carbon\s+bizarre|carbon\s+bazaar|carpool\s+bazaar)\b", "Takaful Bazaar"),
        (r"\b(?:what do you me|what you me|what do me)\b", "what do you mean"),
        (r"\b(?:many years|how many year)\b", "how many years"),
    ]
    for pattern, replacement in replacements:
        cleaned = re.sub(pattern, replacement, cleaned, flags=re.I)
    cleaned = re.sub(r"\bhow\s+how\s+many\s+years\b", "how many years", cleaned, flags=re.I)
    return cleaned

def ensure_complete_sentences(text: str) -> str:
    cleaned = text.strip()
    if cleaned and not cleaned.endswith((".", "!", "?")):
        last_punct = max(cleaned.rfind("."), cleaned.rfind("!"), cleaned.rfind("?"))
        if last_punct > 25: return cleaned[:last_punct + 1].strip()
    return cleaned