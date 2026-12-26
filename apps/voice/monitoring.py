"""
Production monitoring and analytics for Virtual Aroona Voice Service
"""
import time
from typing import Dict, Any, Optional
from loguru import logger

class VoiceAnalytics:
    """Tracks voice conversation metrics for production monitoring"""
    
    def __init__(self, backend_url: str):
        self.backend_url = backend_url
        self.session_metrics: Dict[str, Dict[str, Any]] = {}
    
    def start_session(self, session_id: str) -> None:
        """Initialize session tracking"""
        self.session_metrics[session_id] = {
            "start_time": time.time(),
            "total_turns": 0,
            "failed_turns": 0,
            "avg_response_time": 0.0,
            "stt_failures": 0,
            "llm_failures": 0,
            "tts_failures": 0,
            "handoff_triggered": False,
            "conversation_quality": "unknown"
        }
    
    def record_turn_success(self, session_id: str, latency_ms: int, stt_ms: int, llm_ms: int, tts_ms: int) -> None:
        """Record successful turn metrics"""
        if session_id not in self.session_metrics:
            self.start_session(session_id)
        
        metrics = self.session_metrics[session_id]
        metrics["total_turns"] += 1
        
        # Update running average response time
        current_avg = metrics["avg_response_time"]
        total_turns = metrics["total_turns"]
        metrics["avg_response_time"] = ((current_avg * (total_turns - 1)) + latency_ms) / total_turns
        
        logger.debug(f"[{session_id}] Turn success: {latency_ms}ms total (STT: {stt_ms}ms, LLM: {llm_ms}ms, TTS: {tts_ms}ms)")
    
    def record_turn_failure(self, session_id: str, failure_type: str, error_msg: str) -> None:
        """Record turn failure for debugging"""
        if session_id not in self.session_metrics:
            self.start_session(session_id)
        
        metrics = self.session_metrics[session_id]
        metrics["failed_turns"] += 1
        
        if failure_type == "stt":
            metrics["stt_failures"] += 1
        elif failure_type == "llm":
            metrics["llm_failures"] += 1
        elif failure_type == "tts":
            metrics["tts_failures"] += 1
        
        logger.warning(f"[{session_id}] Turn failure ({failure_type}): {error_msg}")
    
    def record_handoff(self, session_id: str, reason: str) -> None:
        """Record when a conversation triggers handoff to human"""
        if session_id not in self.session_metrics:
            self.start_session(session_id)
        
        self.session_metrics[session_id]["handoff_triggered"] = True
        logger.info(f"[{session_id}] Handoff triggered: {reason}")
    
    def finalize_session(self, session_id: str) -> None:
        """Calculate and log final metrics for a completed voice session."""
        if session_id not in self.session_metrics:
            return
        
        metrics = self.session_metrics[session_id]
        metrics["duration_seconds"] = time.time() - metrics["start_time"]
        
        # Calculate conversation quality score
        if metrics["total_turns"] == 0:
            quality = "no_interaction"
        elif metrics["failed_turns"] / max(metrics["total_turns"], 1) > 0.5:
            quality = "poor"
        elif metrics["avg_response_time"] > 5000:  # >5s is too slow
            quality = "slow"
        elif metrics["handoff_triggered"]:
            quality = "resolved_with_handoff"
        else:
            quality = "good"
        
        metrics["conversation_quality"] = quality
        
        # Clean up
        del self.session_metrics[session_id]
        logger.info(f"[{session_id}] Session finalized: {quality} quality, {metrics['total_turns']} turns")

class ProductionValidator:
    """Validates responses before sending to ensure production quality"""
    
    @staticmethod
    def validate_response(text: str) -> tuple[bool, Optional[str]]:
        """Validate response quality and return (is_valid, error_reason)"""
        if not text or not text.strip():
            return False, "empty_response"
        
        # Check for obvious hallucination patterns
        suspicious_patterns = [
            "I don't actually have information",
            "I'm not sure about that",
            "I cannot provide specific",
            "As an AI",
            "I apologize, but I don't have"
        ]
        
        text_lower = text.lower().strip()
        for pattern in suspicious_patterns:
            if pattern.lower() in text_lower:
                return False, "likely_hallucination"
        
        # Check minimum length for meaningful response
        if len(text.strip().split()) < 3:
            return False, "too_short"
        
        # Check for incomplete sentences
        if not text.strip().endswith(('.', '!', '?')):
            return False, "incomplete_sentence"
        
        return True, None
    
    @staticmethod
    def sanitize_for_speech(text: str) -> str:
        """Clean text for TTS to avoid synthesis issues"""
        import re
        
        # Remove markdown and special characters
        clean_text = re.sub(r'[*_#`~\[\]{}()]', '', text)
        
        # Fix common TTS issues
        clean_text = re.sub(r'\s+', ' ', clean_text)  # Multiple spaces
        clean_text = re.sub(r'\.{2,}', '.', clean_text)  # Multiple periods
        clean_text = clean_text.strip()
        
        return clean_text

# Global analytics instance
analytics: Optional[VoiceAnalytics] = None

def init_analytics(backend_url: str) -> None:
    """Initialize global analytics instance"""
    global analytics
    analytics = VoiceAnalytics(backend_url)

def get_analytics() -> Optional[VoiceAnalytics]:
    """Get the global analytics instance"""
    return analytics