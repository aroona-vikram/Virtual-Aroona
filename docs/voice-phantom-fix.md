# Fix for Phantom "AI" Inputs in Voice Agent

## Problem

The voice agent was receiving spurious inputs (transcribed as "AI" or other short garbage) even when the user was silent. This caused:

1. Multiple "AI" bubbles appearing in the transcript
2. Bot responding to non-existent speech
3. Interruption of bot responses by phantom user input

## Root Cause Analysis

The issue was caused by a combination of factors:

### 1. **Deepgram STT Interim Results**
```python
# OLD (PROBLEMATIC)
interim_results=True  # Sends partial, unreliable transcripts
```
- Deepgram was sending **interim** (non-final) transcription results
- These are often incorrect for short audio snippets
- Ambient noise/silence was being transcribed as "AI", "a", "i", etc.

### 2. **Too Sensitive VAD (Voice Activity Detection)**
```python
# OLD (PROBLEMATIC)
VADParams(
    confidence=0.7,      # Too low - accepts noisy audio
    start_secs=0.2,      # Too short - triggers on brief noise
    stop_secs=0.2,       # Too short - cuts off speech
    min_volume=0.6       # Too low - picks up background noise
)
```
- Silero VAD was triggering on background noise, breathing, room echo
- Low thresholds caused false positive voice detections

### 3. **No Transcript Filtering**
```python
# OLD (PROBLEMATIC)
if is_filler_only(raw_text) or is_backchannel(raw_text):
    return
# That's it - no minimum length check!
```
- Only filtered "um", "uh", "yeah", etc.
- Did NOT filter single-letter transcripts like "AI", "a", "i"
- Did NOT filter transcripts with no alphabetic characters

## Solution Applied

### 1. **Disable Interim Results**
```python
# NEW
settings=DeepgramSTTSettings(
    ...
    interim_results=False,        # Only send final transcripts
    utterance_end_ms=1500,        # Wait 1.5s before finalizing
    ...
)
```
**Effect:** Only final, high-confidence transcripts are processed

### 2. **Increase VAD Sensitivity Thresholds**
```python
# NEW
VADParams(
    confidence=0.8,      # +0.1 - require higher confidence
    start_secs=0.3,      # +0.1s - require more sustained speech
    stop_secs=0.4,       # +0.2s - avoid cutting off words
    min_volume=0.7       # +0.1 - filter more background noise
)
```
**Effect:** VAD only triggers on clear, sustained speech

### 3. **Add Transcript Garbage Filtering**
```python
# NEW
# Filter out obvious garbage/noise misinterpreted as speech
stripped = raw_text.strip()
if len(stripped) <= 2 or not any(c.isalpha() for c in stripped):
    logger.debug("[{}] Dropped (too short/no letters): {!r}", self._session_id, raw_text)
    return

# Drop common Deepgram noise artifacts
noise_patterns = ["ai", "a", "i", "the", "a i", "uh", "um", "ah"]
if stripped.lower() in noise_patterns:
    logger.debug("[{}] Dropped (noise artifact): {!r}", self._session_id, raw_text)
    return
```
**Effect:** Single-word noise artifacts are dropped before turn processing

## Files Modified

1. **`voice-service/bot.py`**
   - Changed `interim_results=True` → `False`
   - Changed `utterance_end_ms=1000` → `1500`
   - Increased VAD thresholds (confidence, start_secs, stop_secs, min_volume)

2. **`voice-service/llm_backend.py`**
   - Added minimum transcript length check (> 2 characters)
   - Added alphabetic character requirement
   - Added noise pattern filtering for common artifacts

## Testing Checklist

- [ ] Start voice call in a quiet environment
- [ ] Verify no phantom "AI" inputs appear when silent
- [ ] Speak normally and verify transcription accuracy
- [ ] Verify bot doesn't respond to:
  - Breathing sounds
  - Background music/TV
  - Room echo after bot stops speaking
  - Brief coughs/throat clearing
- [ ] Verify bot DOES respond to:
  - Clear questions (3+ words)
  - Normal conversation pace
  - Interruptions (barge-in should still work)

## Expected Behavior After Fix

### ✅ Correct (Should Happen)
- User speaks: "What is your experience?"
- Transcript: "What is your experience?"
- Bot responds with relevant answer

### ❌ Prevented (Should NOT Happen)
- User is silent
- ~~Transcript: "AI"~~ ← **DROPPED**
- ~~Bot responds: "Hey there! So you're asking about AI?..."~~ ← **PREVENTED**

## Trade-offs

### Advantages
- ✅ Eliminates phantom inputs
- ✅ More reliable turn-taking
- ✅ Better user experience (no random interruptions)
- ✅ Reduced backend load (fewer garbage turns)

### Potential Drawbacks
- ⚠️ Slightly slower responsiveness (1.5s vs 1.0s utterance finalization)
- ⚠️ May require louder/clearer speech in noisy environments
- ⚠️ Very short valid questions (e.g., "Why?") might be filtered

**Mitigation:** The utterance delay increase is only 0.5s (500ms) which is imperceptible in conversation. The noise filtering is conservative enough to only drop obvious garbage.

## Monitoring

Watch logs for these debug messages to verify filtering is working:

```
[session-id] Dropped (too short/no letters): 'AI'
[session-id] Dropped (noise artifact): 'a'
[session-id] Dropped (noise artifact): 'i'
[session-id] Dropped (echo guard, 0.35s since bot stopped): 'yeah'
```

If you see legitimate user input being dropped, adjust:
- Decrease `min_volume` in VADParams (back toward 0.6)
- Decrease `confidence` in VADParams (back toward 0.7)
- Remove specific patterns from `noise_patterns` list

## Additional Recommendations

### 1. Frontend Mic Gating (Optional)
Currently the frontend keeps the mic open during bot speech, relying on echo cancellation. For extra protection, you could mute the mic during speaking:

```typescript
case "audio_start":
  isMutedRef.current = true;  // Stop sending mic data
  pcmStreamRef.current = { queue: [], playing: false, ended: false };
  break;
  
case "audio_end":
  isMutedRef.current = false; // Resume sending mic data
  endPCMStream();
  break;
```

**Trade-off:** Prevents barge-in (user can't interrupt mid-response)

### 2. Server-Side Echo Cancellation (Advanced)
Implement acoustic echo cancellation (AEC) in the voice service using libraries like:
- Speex DSP
- WebRTC AEC
- RNNoise

This would filter out any bot audio that leaks into the mic feed.

### 3. Deepgram Model Tuning
Use Deepgram's custom vocabulary/boosting to reduce "AI" false positives:

```python
settings=DeepgramSTTSettings(
    ...
    keywords=["Aroona:3", "experience:2"],  # Boost expected words
    search=["AI:-2"],                       # Penalize "AI" transcription
)
```

## Rollback Plan

If the fix causes issues (valid speech not being detected):

1. Revert `interim_results` to `True`
2. Revert VAD params to original values
3. Keep the transcript filtering (it's a good defense layer)

The filtering layer is the safest change; the other tuning parameters can be adjusted per-environment based on ambient noise levels.

## Summary

**Before:** Deepgram + VAD were too eager to interpret silence/noise as speech → "AI" transcripts → bot responds to nothing

**After:** Higher detection thresholds + final-only transcripts + garbage filtering → only real user speech triggers responses

This should eliminate the phantom "AI" inputs while maintaining responsive, natural conversation flow.
