"""
IP-based rate limiting and session management for Virtual Aroona Voice Service
No authentication required - uses hashed IPs for abuse protection following data minimization principles
"""

import time
import asyncio
import hashlib
import hmac
from typing import Dict, Tuple, Optional
from collections import defaultdict, deque
from dataclasses import dataclass
from loguru import logger
import os

@dataclass
class RateLimitConfig:
    """Rate limiting configuration from environment variables"""
    # Sessions per IP per hour
    sessions_per_ip_per_hour: int = int(os.environ.get("SESSIONS_PER_IP_PER_HOUR", "10"))
    
    # Turns per IP per day (to prevent API abuse)
    turns_per_ip_per_day: int = int(os.environ.get("TURNS_PER_IP_PER_DAY", "200"))
    
    # Global concurrent session cap
    max_concurrent_sessions: int = int(os.environ.get("MAX_CONCURRENT_SESSIONS", "20"))
    
    # Hard session duration cap (minutes)
    max_session_duration_minutes: int = int(os.environ.get("MAX_SESSION_DURATION_MINUTES", "15"))
    
    # Per-session turn cap
    max_turns_per_session: int = int(os.environ.get("MAX_TURNS_PER_SESSION", "50"))
    
    # TTL configurations for automatic cleanup
    session_counter_ttl_hours: int = int(os.environ.get("RATE_LIMIT_SESSION_TTL_HOURS", "1"))
    turn_counter_ttl_hours: int = int(os.environ.get("RATE_LIMIT_TURN_TTL_HOURS", "24"))
    
    # IP hashing salt for privacy
    ip_salt: str = os.environ.get("RATE_LIMIT_IP_SALT", "")

def hash_ip_for_rate_limiting(client_ip: str, salt: str) -> str:
    """
    Hash IP address for rate limiting purposes only.
    
    This value is used solely for abuse-prevention rate limiting,
    not for identification, profiling, or tracking. The hash expires
    per the configured TTLs (1 hour for sessions, 24 hours for turns).
    
    Args:
        client_ip: Raw IP address from connection
        salt: Server-side secret salt from environment
        
    Returns:
        SHA-256 hash of IP+salt for use as rate limiting key
    """
    if not salt:
        logger.warning("RATE_LIMIT_IP_SALT not configured - using empty salt (less secure)")
    
    # Create consistent hash for rate limiting
    combined = f"{client_ip}:{salt}"
    return hashlib.sha256(combined.encode('utf-8')).hexdigest()[:16]  # First 16 chars for brevity

class RateLimiter:
    """
    In-memory rate limiter for single-process deployment using hashed IPs for privacy
    For multi-instance deployments, replace with Redis-based implementation
    
    Uses SHA-256 hashed IPs with server-side salt for rate limiting keys to follow
    data minimization principles while maintaining abuse protection functionality.
    """
    
    def __init__(self, config: RateLimitConfig = None):
        self.config = config or RateLimitConfig()
        
        if not self.config.ip_salt:
            logger.error("RATE_LIMIT_IP_SALT environment variable not set - rate limiting security compromised")
        
        # Hashed IP tracking - using deques for automatic cleanup of old entries
        # Keys are sha256(ip + salt)[:16] for privacy, not raw IPs
        self.ip_sessions: Dict[str, deque] = defaultdict(lambda: deque(maxlen=100))
        self.ip_turns: Dict[str, deque] = defaultdict(lambda: deque(maxlen=1000))
        
        # Session tracking - stores hashed IP instead of raw IP
        self.active_sessions: Dict[str, dict] = {}  # session_id -> {ip_hash, start_time, turn_count}
        self.concurrent_sessions = 0
        
        # Cleanup task
        self._cleanup_task = None
        
    async def start_cleanup_task(self):
        """Start background cleanup of expired entries"""
        if self._cleanup_task is None:
            self._cleanup_task = asyncio.create_task(self._cleanup_loop())
    
    async def stop_cleanup_task(self):
        """Stop background cleanup task"""
        if self._cleanup_task:
            self._cleanup_task.cancel()
            try:
                await self._cleanup_task
            except asyncio.CancelledError:
                pass
            self._cleanup_task = None
    
    async def _cleanup_loop(self):
        """Background task to clean up expired entries and long sessions"""
        while True:
            try:
                await asyncio.sleep(300)  # Cleanup every 5 minutes
                
                current_time = time.time()
                
                # Clean up old IP hash entries with explicit TTLs
                session_ttl = self.config.session_counter_ttl_hours * 3600
                turn_ttl = self.config.turn_counter_ttl_hours * 3600
                
                session_cutoff = current_time - session_ttl
                turn_cutoff = current_time - turn_ttl
                
                # Remove expired session entries
                for ip_hash in list(self.ip_sessions.keys()):
                    sessions = self.ip_sessions[ip_hash]
                    while sessions and sessions[0] < session_cutoff:
                        sessions.popleft()
                    
                    if not sessions:
                        del self.ip_sessions[ip_hash]
                
                # Remove expired turn entries
                for ip_hash in list(self.ip_turns.keys()):
                    turns = self.ip_turns[ip_hash]
                    while turns and turns[0] < turn_cutoff:
                        turns.popleft()
                    
                    if not turns:
                        del self.ip_turns[ip_hash]
                
                # Check for sessions that have exceeded duration limit
                max_duration = self.config.max_session_duration_minutes * 60
                expired_sessions = []
                
                for session_id, session_info in self.active_sessions.items():
                    if current_time - session_info['start_time'] > max_duration:
                        expired_sessions.append(session_id)
                
                # Note: We can't force-close sessions from here as we don't have WebSocket refs
                # The session duration check will be done in check_session_limits()
                
                logger.debug(f"Cleanup: {len(self.ip_sessions)} hashed IPs with recent sessions, "
                           f"{len(self.ip_turns)} hashed IPs with recent turns, "
                           f"{len(expired_sessions)} expired sessions detected. "
                           f"TTL: sessions={session_ttl//3600}h, turns={turn_ttl//3600}h")
                
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.warning(f"Rate limiter cleanup error: {e}")
    
    def can_start_session(self, client_ip: str) -> Tuple[bool, Optional[str]]:
        """
        Check if IP can start a new session using hashed IP for privacy
        Returns (allowed, error_message)
        """
        current_time = time.time()
        
        # Hash IP for rate limiting - raw IP only exists transiently in this function
        ip_hash = hash_ip_for_rate_limiting(client_ip, self.config.ip_salt)
        
        # Check global concurrent session limit
        if self.concurrent_sessions >= self.config.max_concurrent_sessions:
            return False, "We're at capacity right now. Please try again in a few minutes."
        
        # Check sessions per IP per hour using hashed IP
        session_ttl = self.config.session_counter_ttl_hours * 3600
        session_cutoff = current_time - session_ttl
        ip_recent_sessions = self.ip_sessions[ip_hash]
        
        # Clean old entries with explicit TTL
        while ip_recent_sessions and ip_recent_sessions[0] < session_cutoff:
            ip_recent_sessions.popleft()
        
        if len(ip_recent_sessions) >= self.config.sessions_per_ip_per_hour:
            return False, f"You've reached the session limit. Please wait before starting a new conversation."
        
        return True, None
    
    def start_session(self, session_id: str, client_ip: str) -> bool:
        """
        Register a new session start using hashed IP for privacy
        Returns True if successful, False if limits exceeded
        """
        allowed, _ = self.can_start_session(client_ip)
        if not allowed:
            return False
        
        current_time = time.time()
        
        # Hash IP for rate limiting - raw IP only exists transiently in this function
        ip_hash = hash_ip_for_rate_limiting(client_ip, self.config.ip_salt)
        
        # Record session start using hashed IP
        self.ip_sessions[ip_hash].append(current_time)
        self.active_sessions[session_id] = {
            'ip_hash': ip_hash,  # Store hashed IP, not raw IP
            'start_time': current_time,
            'turn_count': 0
        }
        self.concurrent_sessions += 1
        
        logger.info(f"Session started: {session_id} from hashed IP {ip_hash[:8]}... "
                   f"Concurrent: {self.concurrent_sessions}/{self.config.max_concurrent_sessions}")
        
        return True
    
    def end_session(self, session_id: str) -> None:
        """Clean up session tracking when session ends"""
        if session_id in self.active_sessions:
            session_info = self.active_sessions[session_id]
            duration = time.time() - session_info['start_time']
            
            logger.info(f"Session ended: {session_id} from hashed IP {session_info['ip_hash'][:8]}... "
                       f"Duration: {duration:.1f}s, Turns: {session_info['turn_count']}")
            
            del self.active_sessions[session_id]
            self.concurrent_sessions = max(0, self.concurrent_sessions - 1)
    
    def can_process_turn(self, session_id: str, client_ip: str) -> Tuple[bool, Optional[str]]:
        """
        Check if session can process another turn
        Returns (allowed, error_message)
        """
        current_time = time.time()
        
        # Check session existence and duration
        if session_id not in self.active_sessions:
            return False, "Session not found. Please start a new conversation."
        
        session_info = self.active_sessions[session_id]
        session_duration = current_time - session_info['start_time']
        max_duration = self.config.max_session_duration_minutes * 60
        
        if session_duration > max_duration:
            return False, f"This conversation has reached the {self.config.max_session_duration_minutes}-minute limit. Thanks for your interest in my profile! For longer discussions, please contact me directly."
        
        # Check per-session turn limit
        if session_info['turn_count'] >= self.config.max_turns_per_session:
            return False, f"We've covered a lot of ground in this conversation! For more detailed discussions about my background, please reach out to me directly via LinkedIn or email."
        
        # Check turns per IP per day using hashed IP
        ip_hash = hash_ip_for_rate_limiting(client_ip, self.config.ip_salt)
        turn_ttl = self.config.turn_counter_ttl_hours * 3600
        turn_cutoff = current_time - turn_ttl
        ip_recent_turns = self.ip_turns[ip_hash]
        
        # Clean old entries with explicit TTL
        while ip_recent_turns and ip_recent_turns[0] < turn_cutoff:
            ip_recent_turns.popleft()
        
        if len(ip_recent_turns) >= self.config.turns_per_ip_per_day:
            return False, "You've been quite thorough today! For additional questions, please contact Aroona directly."
        
        return True, None
    
    def record_turn(self, session_id: str, client_ip: str) -> bool:
        """
        Record a turn for the session and IP using hashed IP for privacy
        Returns True if successful, False if limits exceeded
        """
        allowed, _ = self.can_process_turn(session_id, client_ip)
        if not allowed:
            return False
        
        current_time = time.time()
        
        # Hash IP for rate limiting - raw IP only exists transiently in this function
        ip_hash = hash_ip_for_rate_limiting(client_ip, self.config.ip_salt)
        
        # Record turn using hashed IP
        self.ip_turns[ip_hash].append(current_time)
        if session_id in self.active_sessions:
            self.active_sessions[session_id]['turn_count'] += 1
        
        return True
    
    def get_session_info(self, session_id: str) -> Optional[dict]:
        """Get session information for monitoring"""
        return self.active_sessions.get(session_id)
    
    def get_stats(self) -> dict:
        """Get current rate limiter statistics"""
        current_time = time.time()
        
        # Use configurable TTLs instead of hardcoded values
        session_ttl = self.config.session_counter_ttl_hours * 3600
        turn_ttl = self.config.turn_counter_ttl_hours * 3600
        
        session_cutoff = current_time - session_ttl
        turn_cutoff = current_time - turn_ttl
        
        # Count recent activity using hashed IPs
        recent_sessions = 0
        recent_turns = 0
        
        for sessions in self.ip_sessions.values():
            recent_sessions += sum(1 for ts in sessions if ts > session_cutoff)
        
        for turns in self.ip_turns.values():
            recent_turns += sum(1 for ts in turns if ts > turn_cutoff)
        
        return {
            'concurrent_sessions': self.concurrent_sessions,
            'max_concurrent_sessions': self.config.max_concurrent_sessions,
            'sessions_in_ttl_window': recent_sessions,
            'turns_in_ttl_window': recent_turns,
            'active_sessions_count': len(self.active_sessions),
            'tracked_hashed_ips_sessions': len(self.ip_sessions),
            'tracked_hashed_ips_turns': len(self.ip_turns),
            'session_ttl_hours': self.config.session_counter_ttl_hours,
            'turn_ttl_hours': self.config.turn_counter_ttl_hours,
        }

# Global rate limiter instance
_rate_limiter: Optional[RateLimiter] = None

def get_rate_limiter() -> RateLimiter:
    """Get or create the global rate limiter instance"""
    global _rate_limiter
    if _rate_limiter is None:
        _rate_limiter = RateLimiter()
    return _rate_limiter

async def init_rate_limiter():
    """Initialize the rate limiter with cleanup task"""
    limiter = get_rate_limiter()
    await limiter.start_cleanup_task()
    logger.info(f"Rate limiter initialized with config: "
               f"sessions_per_ip_per_hour={limiter.config.sessions_per_ip_per_hour}, "
               f"max_concurrent={limiter.config.max_concurrent_sessions}, "
               f"max_duration={limiter.config.max_session_duration_minutes}min")

async def cleanup_rate_limiter():
    """Cleanup rate limiter on shutdown"""
    global _rate_limiter
    if _rate_limiter:
        await _rate_limiter.stop_cleanup_task()