# Voice Service WebSocket Protocol Reference

## Message Types (Client → Server)

### Audio Input
```javascript
// Raw PCM16 audio from microphone (binary)
ws.send(int16ArrayBuffer);  // 512-sample chunks @ 16kHz
```

### Playback Acknowledgment
```json
{
  "type": "playback_done"
}
```
Sent when client finishes playing assistant audio. Signals server that the user is listening again.

---

## Message Types (Server → Client)

### 1. Status Updates
```json
{
  "type": "status",
  "text": "listening" | "thinking"
}
```
- `"listening"`: Server is processing speech, client should unmute mic
- `"thinking"`: Server is generating a response

### 2. User Transcription
```json
{
  "type": "transcription",
  "text": "What's the weather like today?"
}
```
Final transcription of user's speech.

### 3. Assistant Response Text
```json
{
  "type": "text",
  "text": "The weather is sunny and 72 degrees."
}
```
Text of assistant's response (for display in transcript).

### 4. Audio Stream Start
```json
{
  "type": "audio_start",
  "mime": "audio/l16;rate=16000"
}
```
Signals that audio chunks will follow. Client should prepare to receive and play PCM16 binary data.

**⚠️ Changed from:** `"mime": "audio/mpeg"` (MP3) in pre-Pipecat version.

### 5. Audio Data (Binary)
```
ArrayBuffer containing raw PCM16 samples
```
- **Format:** Signed 16-bit integers (Int16Array)
- **Channels:** Mono (1 channel)
- **Sample Rate:** 16,000 Hz
- **Endianness:** Little-endian (native JavaScript)

**Example processing:**
```javascript
if (e.data instanceof ArrayBuffer) {
  const samples = new Int16Array(e.data);
  // Convert to Float32 for Web Audio API
  const float32 = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    float32[i] = samples[i] / (samples[i] < 0 ? 0x8000 : 0x7FFF);
  }
  // Play using AudioContext
  const audioBuffer = audioContext.createBuffer(1, float32.length, 16000);
  audioBuffer.getChannelData(0).set(float32);
  // ... create and start AudioBufferSourceNode
}
```

### 6. Audio Stream End
```json
{
  "type": "audio_end"
}
```
Signals that no more audio chunks will be sent for this response. Client should play remaining buffered chunks and send `playback_done`.

### 7. Interrupt
```json
{
  "type": "interrupt"
}
```
Server detected user speech while assistant was talking. Client should immediately stop audio playback.

### 8. Latency Metrics
```json
{
  "type": "latency",
  "llm_ms": 450,
  "total_ms": 890
}
```
Performance metrics for debugging (optional, client can ignore).

---

## Protocol Flow Examples

### Successful Turn
```
Client: [sends audio chunks]
Server: {"type": "transcription", "text": "Hello"}
Server: {"type": "status", "text": "thinking"}
Server: {"type": "text", "text": "Hi there!"}
Server: {"type": "audio_start", "mime": "audio/l16;rate=16000"}
Server: [PCM16 chunk 1]
Server: [PCM16 chunk 2]
Server: [PCM16 chunk 3]
Server: {"type": "audio_end"}
Client: {"type": "playback_done"}
Server: {"type": "status", "text": "listening"}
```

### Interrupted Turn (Barge-in)
```
Client: [sends audio chunks]
Server: {"type": "transcription", "text": "Tell me a story"}
Server: {"type": "status", "text": "thinking"}
Server: {"type": "text", "text": "Once upon a time..."}
Server: {"type": "audio_start", "mime": "audio/l16;rate=16000"}
Server: [PCM16 chunk 1]
Server: [PCM16 chunk 2]
Client: [user starts speaking]
Server: {"type": "interrupt"}         ← Server detected speech
Client: [stops playback immediately]
Server: {"type": "transcription", "text": "Stop"}
Server: {"type": "status", "text": "thinking"}
Server: {"type": "text", "text": "I understand."}
Server: {"type": "audio_start", "mime": "audio/l16;rate=16000"}
...
```

### Rate Limit Exceeded
```
Client: [sends audio chunks for 61st turn]
Server: {"type": "transcription", "text": "Another question"}
Server: {"type": "status", "text": "thinking"}
Server: {"type": "text", "text": "Rate limit reached. Please try again later."}
Server: {"type": "audio_start", "mime": "audio/l16;rate=16000"}
Server: [PCM16 chunks with limit message]
Server: {"type": "audio_end"}
Server: [closes WebSocket]
Client: [displays error state]
```

---

## Audio Format Specification

### PCM16 (Linear16)
| Property       | Value                          |
|----------------|--------------------------------|
| Encoding       | Linear PCM (signed integers)   |
| Bit Depth      | 16 bits per sample             |
| Channels       | 1 (mono)                       |
| Sample Rate    | 16,000 Hz                      |
| Byte Order     | Little-endian                  |
| Container      | Raw (no header)                |
| MIME Type      | `audio/l16;rate=16000`         |

### Chunk Characteristics
- **Size:** Variable (typically 8,000-32,000 bytes = 0.25-1.0 seconds)
- **Boundaries:** Not aligned to any specific duration
- **Latency:** First chunk arrives ~200-500ms after text message
- **Total Duration:** 1-10 seconds depending on response length

### Bandwidth
- **PCM16 @ 16kHz mono:** 32,000 bytes/sec = ~256 kbps
- **Comparison to MP3 (old):** ~8x larger payload
- **Network requirements:** ~1 Mbps recommended for smooth streaming

---

## Client Implementation Requirements

### Minimum Required
1. ✅ WebSocket with binary support (`binaryType = "arraybuffer"`)
2. ✅ Web Audio API (`AudioContext`, `AudioBuffer`, `AudioBufferSourceNode`)
3. ✅ TypedArray support (`Int16Array`, `Float32Array`)
4. ✅ Microphone input via `getUserMedia` + `AudioWorklet`

### Recommended
1. ✅ Audio chunk buffering/queueing for gapless playback
2. ✅ Graceful interruption handling (stop mid-chunk)
3. ✅ Latency tracking for debugging
4. ✅ Connection state management (reconnect on error)

### Not Required
- ❌ MP3/AAC decoding
- ❌ MediaSource API
- ❌ Advanced DSP (resampling, filtering, etc.)

---

## Debugging Tips

### Verify Audio Format
```javascript
ws.addEventListener('message', (e) => {
  if (e.data instanceof ArrayBuffer) {
    const view = new Int16Array(e.data);
    console.log('Chunk:', view.length, 'samples =', view.length/16000, 'seconds');
    
    // Check for silence (bad encoding)
    const nonZero = Array.from(view).filter(s => s !== 0).length;
    console.log('Non-zero samples:', (nonZero/view.length*100).toFixed(1), '%');
    
    // Check amplitude range (clipping detection)
    const max = Math.max(...Array.from(view).map(Math.abs));
    console.log('Peak amplitude:', max, max > 32700 ? '⚠️ CLIPPING' : '✅ OK');
  }
});
```

### Measure Playback Latency
```javascript
let audioStartTime = null;

// In message handler:
case "audio_start":
  audioStartTime = performance.now();
  break;

// In playPCMChunk (when first chunk plays):
if (audioStartTime) {
  console.log('Time to first audio:', performance.now() - audioStartTime, 'ms');
  audioStartTime = null;
}
```

### Check for Gaps/Overlap
```javascript
let lastChunkEndTime = 0;

// After each chunk finishes playing:
const chunkDuration = samples.length / 16000;
const now = audioContext.currentTime;
const gap = now - lastChunkEndTime;
if (gap > 0.01) console.warn('Gap detected:', gap * 1000, 'ms');
if (gap < -0.01) console.warn('Overlap detected:', -gap * 1000, 'ms');
lastChunkEndTime = now + chunkDuration;
```

---

## Migration from Old Protocol

### Changes
| Aspect              | Old (Pre-Pipecat)       | New (Pipecat 1.7.0)          |
|---------------------|-------------------------|------------------------------|
| Audio format        | MP3                     | PCM16                        |
| MIME type           | `audio/mpeg`            | `audio/l16;rate=16000`       |
| Playback method     | MediaSource + `<audio>` | Web Audio API                |
| Message: `audio`    | Used (precedes binary)  | **Removed**                  |
| Chunk size          | Fixed (~8KB MP3)        | Variable (~16-32KB PCM)      |
| Bandwidth           | ~32 kbps                | ~256 kbps                    |

### Breaking Changes
1. ❌ Old clients cannot decode PCM16 as MP3
2. ❌ `{"type": "audio"}` message removed (no longer needed)
3. ❌ MediaSource API no longer used
4. ✅ All other JSON messages unchanged (backward compatible)

### Client Update Required
**Yes** - Frontend must be updated to handle PCM16. No graceful degradation path.

---

## Error Handling

### Connection Errors
```javascript
ws.onerror = () => {
  console.error('WebSocket error');
  setStatus('error');
  // Recommend: show "Connection lost" UI + retry button
};

ws.onclose = (event) => {
  if (!event.wasClean) {
    console.error('Connection closed unexpectedly:', event.code, event.reason);
  }
  // Cleanup audio resources
};
```

### Audio Decode Errors
```javascript
try {
  const audioBuffer = audioContext.createBuffer(1, samples.length, 16000);
  audioBuffer.getChannelData(0).set(float32Samples);
} catch (err) {
  console.error('Audio buffer creation failed:', err);
  // This is rare; may indicate corrupted PCM data
  // Recommend: skip chunk and continue with next
}
```

### Silence Detection
```javascript
// If >5 seconds of silence received, audio may be broken
const samples = new Int16Array(pcmData);
const isSilent = samples.every(s => Math.abs(s) < 100);
if (isSilent) {
  console.warn('Silent audio chunk received');
  // Don't play silence, just increment playback position
}
```

---

## Security & Privacy

### Audio Handling
- ✅ Audio is **not stored** on server (ephemeral processing only)
- ✅ WebSocket traffic should use WSS (TLS encryption)
- ✅ No cookies/auth headers exposed in voice protocol
- ❌ No content filtering on raw audio (only on transcripts)

### Rate Limiting
- Per-IP connection limits (default: 60 turns/session, 3600 turns/day)
- Hashed IP for abuse prevention (not stored long-term)
- See `rate_limiter.py` for configuration

### Recommendations
1. Deploy voice service behind HTTPS (WSS)
2. Implement connection timeout (default: 30 minutes)
3. Monitor for abuse patterns (spam, automated calls)
4. Add CSP headers to prevent WebSocket hijacking

---

## Performance Benchmarks

### Typical Latencies (p50)
- **User stops speaking → transcription:** 800-1200ms
- **Transcription → LLM response text:** 400-800ms  
- **Text → first audio chunk:** 200-400ms
- **Total (speech → audio):** 1400-2400ms

### Audio Quality
- **Sample rate:** 16kHz (sufficient for speech, not music)
- **Bit depth:** 16-bit (96dB dynamic range)
- **Subjective quality:** Equivalent to phone call (narrowband)
- **Artifacts:** Minimal (Deepgram TTS is production-grade)

### Network Usage (per turn)
- **User speech:** ~10-20 KB (2-4 seconds PCM16 upload)
- **Assistant audio:** ~50-150 KB (3-8 seconds PCM16 download)
- **JSON messages:** <1 KB (negligible)
- **Total per turn:** ~60-170 KB

---

## Testing Protocol Compliance

### Unit Test: Message Parsing
```javascript
// Verify client correctly handles all message types
const testMessages = [
  '{"type":"status","text":"listening"}',
  '{"type":"transcription","text":"test"}',
  '{"type":"text","text":"response"}',
  '{"type":"audio_start","mime":"audio/l16;rate=16000"}',
  '{"type":"audio_end"}',
  '{"type":"interrupt"}',
  '{"type":"latency","llm_ms":100,"total_ms":200}',
];

testMessages.forEach(msg => {
  const parsed = JSON.parse(msg);
  // Ensure no exceptions thrown
  handleMessage(parsed);
});
```

### Integration Test: Audio Playback
```javascript
// Generate synthetic PCM16 chunk (440Hz sine wave)
const sampleRate = 16000;
const duration = 1.0; // seconds
const frequency = 440; // A4
const samples = new Int16Array(sampleRate * duration);
for (let i = 0; i < samples.length; i++) {
  samples[i] = Math.sin(2 * Math.PI * frequency * i / sampleRate) * 32767;
}

// Feed to client, verify audio plays
playPCMChunk(samples.buffer);
// Should hear 1-second tone at 440Hz
```

### Load Test: Streaming
```javascript
// Send 100 chunks rapidly, verify no drops
for (let i = 0; i < 100; i++) {
  const chunk = new Int16Array(8000); // 0.5 seconds
  playPCMChunk(chunk.buffer);
}
// Verify all chunks buffered and played sequentially
// Expected total playback time: 50 seconds
```

---

## References

- [Pipecat Documentation](https://docs.pipecat.ai/)
- [Deepgram TTS API](https://developers.deepgram.com/docs/tts)
- [Web Audio API Spec](https://www.w3.org/TR/webaudio/)
- [PCM Audio Format](https://en.wikipedia.org/wiki/Pulse-code_modulation)
- Backend implementation: `voice-service/bot.py`
- Frontend implementation: `frontend/app/components/VoiceCall.tsx`
