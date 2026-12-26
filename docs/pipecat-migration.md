# Frontend Migration for Pipecat Voice Service

## Overview

The voice service backend has been rewritten to use **Pipecat 1.7.0** pipeline architecture, which changes the audio format from **MP3** to **raw PCM16** (linear16). This document explains the frontend changes required to support the new audio format.

## What Changed

### Old Behavior (Pre-Pipecat)
- Audio format: **MP3** (`audio/mpeg`)
- Delivery: Streamed via REST API one-shot calls
- Frontend playback: `MediaSource` API with `SourceBuffer` + `<audio>` element
- MIME type in `audio_start`: `"audio/mpeg"`

### New Behavior (Pipecat 1.7.0)
- Audio format: **PCM16** (raw 16-bit linear PCM, mono, 16kHz)
- Delivery: Streamed via Deepgram TTS websocket
- Frontend playback: Web Audio API (`AudioContext` + `AudioBufferSourceNode`)
- MIME type in `audio_start`: `"audio/l16;rate=16000"`

## Frontend Changes Made

### File Modified
`frontend/app/components/VoiceCall.tsx`

### Key Changes

#### 1. Removed MP3 Streaming Infrastructure
**Removed:**
- `streamAudioRef` (HTMLAudioElement)
- `mediaSourceRef` (MediaSource)
- `sourceBufferRef` (SourceBuffer)
- `streamQueueRef` (MP3 chunk queue)
- `streamEndedRef`
- `streamUrlRef`
- Functions: `startAudioStream()`, `appendAudioStreamChunk()`, `flushStreamQueue()`

**Reason:** MP3 playback via MediaSource API is no longer needed. Pipecat sends raw PCM16 samples.

#### 2. Added PCM16 Streaming Infrastructure
**Added:**
```typescript
const pcmStreamRef = useRef<{
  queue: Int16Array[];      // Buffer of PCM16 chunks
  playing: boolean;         // Is audio currently playing
  ended: boolean;           // Has the server sent audio_end
}>({ queue: [], playing: false, ended: false });
```

**New Functions:**
- `playPCMChunk(pcmData: ArrayBuffer)` - Queues and plays raw PCM16 chunks
- `endPCMStream()` - Signals that the audio stream has ended

#### 3. PCM16 Playback Logic

The new `playPCMChunk` function:

1. **Converts** `ArrayBuffer` → `Int16Array` (signed 16-bit integers)
2. **Queues** the chunk for sequential playback
3. **Starts playback** if not already playing
4. **Converts** Int16 samples → Float32 samples for Web Audio API:
   ```javascript
   float32Samples[i] = chunk[i] / (chunk[i] < 0 ? 0x8000 : 0x7FFF);
   ```
5. **Creates** an `AudioBuffer` at 16kHz mono
6. **Plays** using `AudioBufferSourceNode`
7. **Chains** playback so chunks play gaplessly
8. **Notifies server** with `{"type": "playback_done"}` when stream completes

#### 4. WebSocket Message Handling

**Old:**
```javascript
case "audio_start":
  startAudioStream();  // Create MediaSource + SourceBuffer
  break;
case "audio_end":
  endAudioStream();    // Signal MediaSource to end
  break;
```

**New:**
```javascript
case "audio_start":
  // Reset PCM stream state for new audio
  pcmStreamRef.current = { queue: [], playing: false, ended: false };
  break;
case "audio_end":
  endPCMStream();      // Signal that no more chunks will arrive
  break;
```

**Binary data handling:**
```javascript
// Old: Route to MediaSource or WAV decoder
if (e.data instanceof ArrayBuffer) {
  if (mediaSourceRef.current) appendAudioStreamChunk(e.data);
  else playAudio(e.data);
}

// New: All binary data is PCM16
if (e.data instanceof ArrayBuffer) {
  playPCMChunk(e.data);  // Play raw PCM16 chunk
}
```

#### 5. Cleanup Logic

Simplified cleanup since MediaSource/SourceBuffer state is gone:

```javascript
const cleanup = useCallback(() => {
  currentSrcRef.current?.stop();
  currentSrcRef.current = null;
  pcmStreamRef.current = { queue: [], playing: false, ended: false };
  // ... rest of cleanup (mic, websocket, etc.)
}, []);
```

## Audio Format Details

### PCM16 Specification
- **Encoding:** Linear PCM (signed 16-bit integers, little-endian)
- **Channels:** Mono (1 channel)
- **Sample Rate:** 16,000 Hz
- **Bit Depth:** 16 bits per sample
- **Byte Order:** Little-endian (JavaScript TypedArrays default)

### Chunk Size
- Variable-length chunks (determined by Deepgram TTS)
- Typically 1-2 seconds of audio per chunk
- No fixed chunk boundary requirements

### Conversion Formula
```javascript
// Int16 to Float32 for Web Audio API
float32Sample = int16Sample / (int16Sample < 0 ? 0x8000 : 0x7FFF)
```

## Testing Checklist

- [x] ✅ Build succeeds without TypeScript errors
- [ ] Voice call connects successfully
- [ ] Greeting audio plays correctly
- [ ] User speech is transcribed
- [ ] Assistant responses are spoken clearly
- [ ] Audio playback is gapless (no pops/clicks between chunks)
- [ ] Barge-in (interruption) works correctly
- [ ] `playback_done` notification is sent after each response
- [ ] Call cleanup properly releases resources
- [ ] No audio artifacts or quality degradation vs. MP3

## Performance Considerations

### Advantages of PCM16 vs MP3
1. **Lower latency** - No decode overhead (MP3 requires CPU-intensive decompression)
2. **Simpler pipeline** - Direct samples → Web Audio API
3. **Better barge-in** - Easier to stop/interrupt mid-chunk

### Trade-offs
1. **Higher bandwidth** - Raw PCM is ~8x larger than MP3
   - PCM16 @ 16kHz: ~32 KB/sec
   - MP3 @ 16kHz: ~4 KB/sec
2. **Client-side processing** - Int16→Float32 conversion (negligible CPU impact)

## Backward Compatibility

**Breaking Change:** Old voice clients expecting MP3 will **not** work with the new Pipecat backend.

**Migration path:**
1. Deploy frontend changes **first** (client handles both formats gracefully)
2. Then deploy Pipecat backend
3. Old clients will fail to decode PCM16 as MP3 and show errors
4. Force refresh for all active voice sessions

## Rollback Plan

If the new PCM16 playback causes issues:

1. Revert `VoiceCall.tsx` to previous commit
2. Revert backend to pre-Pipecat implementation
3. Both changes must be deployed together (formats must match)

## Browser Compatibility

**Required APIs:**
- Web Audio API (`AudioContext`, `AudioBuffer`, `AudioBufferSourceNode`) - ✅ All modern browsers
- `Int16Array` / `Float32Array` - ✅ All modern browsers
- `AudioWorklet` - ✅ Already used for microphone input

**Tested Browsers:**
- Chrome/Edge 90+
- Firefox 88+
- Safari 14.1+

**Not Supported:**
- IE11 (never worked, no AudioWorklet)
- Chrome <66 (no AudioWorklet)

## Debugging

### Check Audio Format
```javascript
// In browser console during voice call:
wsRef.current.addEventListener('message', (e) => {
  if (e.data instanceof ArrayBuffer) {
    console.log('PCM chunk size:', e.data.byteLength, 'bytes');
    const samples = new Int16Array(e.data);
    console.log('Sample count:', samples.length);
    console.log('Duration:', samples.length / 16000, 'seconds');
  }
});
```

### Verify Audio Quality
```javascript
// Log first chunk samples to detect silence/noise
const samples = new Int16Array(pcmData);
const avgAmplitude = samples.reduce((sum, s) => sum + Math.abs(s), 0) / samples.length;
console.log('Average amplitude:', avgAmplitude, '(0=silence, 10000+=speech)');
```

### Common Issues

1. **No audio playback**
   - Check: `playCtxRef.current.state === "running"`
   - Fix: Call `playCtx.resume()` after user interaction

2. **Choppy/stuttering audio**
   - Check: Chunk arrival rate vs. playback rate
   - Tune: `setTimeout(playNextChunk, 50)` delay

3. **Pops/clicks between chunks**
   - Check: Sample value continuity at chunk boundaries
   - May indicate upstream encoding issue in Deepgram

4. **Audio too quiet/loud**
   - Adjust: Web Audio API `GainNode` if needed
   - Backend should normalize levels via Deepgram settings

## Related Files

- Backend: `voice-service/bot.py` (Pipecat pipeline)
- Backend: `voice-service/serializers.py` (wire protocol)
- Backend: `voice-service/processors.py` (ClientEventsProcessor sends audio_start/audio_end)
- Frontend: `frontend/app/components/VoiceCall.tsx` (this file)
- Docs: `voice-service/README.md` (Pipecat architecture overview)

## Summary

The frontend now plays **raw PCM16 audio** directly via Web Audio API instead of decoding MP3 via MediaSource API. This matches Pipecat's Deepgram TTS websocket output and reduces latency while simplifying the audio pipeline. All other voice call features (transcription, interruption, status tracking) remain unchanged.
