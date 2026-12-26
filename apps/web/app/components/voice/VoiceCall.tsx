"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type CallStatus = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "error";

interface Transcript {
  id: string;
  role: "user" | "assistant";
  text: string;
}

const VOICE_URL =
  process.env.NEXT_PUBLIC_VOICE_SERVICE_URL || "ws://localhost:7860/ws";

// ─── AudioWorklet ─────────────────────────────────────────────────────────────
// Sends raw PCM in 512-sample chunks — exactly what SileroVAD expects.
// Accumulating larger chunks adds unnecessary latency.
const WORKLET_CODE = `
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf   = new Int16Array(512);
    this._count = 0;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this._buf[this._count++] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      if (this._count === 512) {
        this.port.postMessage(this._buf.buffer, [this._buf.buffer]);
        this._buf   = new Int16Array(512);
        this._count = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic-processor', MicProcessor);
`;

interface VoiceCallProps {
  onClose: () => void;
  /** When true, renders as a full-page card instead of a modal overlay */
  fullPage?: boolean;
}

export default function VoiceCall({ onClose, fullPage = false }: VoiceCallProps) {
  const [status, setStatus] = useState<CallStatus>("idle");
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  // Avatar support removed - using transcript-only view

  const wsRef = useRef<WebSocket | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  /** Tracks the currently-playing AudioBufferSourceNode so we can stop it */
  const currentSrcRef = useRef<AudioBufferSourceNode | null>(null);
  /** Serialises audio playback so messages never race */
  const audioQueueRef = useRef<Promise<void>>(Promise.resolve());
  /** For streaming PCM16 audio playback */
  const pcmStreamRef = useRef<{
    queue: Int16Array[];
    playing: boolean;
    ended: boolean;
  }>({ queue: [], playing: false, ended: false });
  const playbackGenerationRef = useRef(0);
  /** Wall-clock (AudioContext) time the next scheduled chunk should start at */
  const nextStartTimeRef = useRef(0);
  // Avatar support removed

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcripts]);

  // ── Cleanup ──────────────────────────────────────────────────────────────
  const cleanup = useCallback(() => {
    currentSrcRef.current?.stop();
    currentSrcRef.current = null;
    pcmStreamRef.current = { queue: [], playing: false, ended: false };
    workletRef.current?.disconnect();
    sourceRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    micCtxRef.current?.close();
    playCtxRef.current?.close();
    wsRef.current?.close();
    workletRef.current = null;
    sourceRef.current = null;
    streamRef.current = null;
    micCtxRef.current = null;
    playCtxRef.current = null;
    wsRef.current = null;
    audioQueueRef.current = Promise.resolve();
    playbackGenerationRef.current += 1;
  }, []);

  const cleanupRef = useRef(cleanup);

  useEffect(() => {
    cleanupRef.current = cleanup;
  }, [cleanup]);

  useEffect(() => {
    return () => cleanupRef.current();
  }, []); // runs only on unmount

  // Avatar support removed

  // ── Play PCM16 audio stream ──────────────────────────────────────────────
  // Handles streaming PCM16 audio from Pipecat's Deepgram TTS websocket.
  // Audio arrives as raw Int16 samples at 16kHz. Each chunk is scheduled at
  // an exact AudioContext time computed from the previous chunk's end time,
  // instead of being chained through source.onended — chaining via a JS
  // callback leaves small, audible gaps between chunks. Scheduling on the
  // audio clock gives gapless playback regardless of callback jitter.
  const playPCMChunk = useCallback((pcmData: ArrayBuffer) => {
    const ctx = playCtxRef.current;
    if (!ctx || ctx.state === "closed") return;

    const generation = playbackGenerationRef.current;
    const samples = new Int16Array(pcmData);

    const float32Samples = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      float32Samples[i] = samples[i] / (samples[i] < 0 ? 0x8000 : 0x7fff);
    }

    // playCtx is created at 16000Hz (see startCall) to match this data
    // exactly, so no per-chunk resampling artifacts.
    const audioBuffer = ctx.createBuffer(1, float32Samples.length, 16000);
    audioBuffer.getChannelData(0).set(float32Samples);

    if (!pcmStreamRef.current.playing) {
      pcmStreamRef.current.playing = true;
      setStatus("speaking");
      // Small lead-in so the very first chunk isn't scheduled in the past.
      nextStartTimeRef.current = ctx.currentTime + 0.05;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    currentSrcRef.current = source;

    const startAt = Math.max(nextStartTimeRef.current, ctx.currentTime);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;

    source.onended = () => {
      if (generation !== playbackGenerationRef.current) return;
      // Only flip "playing" off / tell the server we're done once we're at
      // (or past) the end of everything we've scheduled AND the server has
      // told us the stream is finished.
      if (pcmStreamRef.current.ended && ctx.currentTime >= nextStartTimeRef.current - 0.01) {
        pcmStreamRef.current.playing = false;
        wsRef.current?.send(JSON.stringify({ type: "playback_done" }));
      }
    };
  }, []);

  const endPCMStream = useCallback(() => {
    pcmStreamRef.current.ended = true;
  }, []);

  const stopPlayback = useCallback(() => {
    playbackGenerationRef.current += 1;
    currentSrcRef.current?.stop();
    currentSrcRef.current = null;
    pcmStreamRef.current = { queue: [], playing: false, ended: false };
    nextStartTimeRef.current = 0;
    audioQueueRef.current = Promise.resolve();
    setStatus("listening");
  }, []);
  // Avatar support removed

  // ── Start call ────────────────────────────────────────────────────────────
  const startCall = useCallback(async () => {
    setStatus("connecting");
    setTranscripts([]);

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
    } catch {
      setStatus("error");
      return;
    }
    streamRef.current = stream;

    // Mic context at 16 kHz — Deepgram STT & Silero VAD input requirement
    const micCtx = new AudioContext({ sampleRate: 16000 });
    micCtxRef.current = micCtx;

    // Separate playback context — forced to 16kHz to exactly match the
    // Deepgram PCM stream. Letting the browser resample every small chunk
    // independently (its default rate is usually 44.1/48kHz) is what was
    // causing the audible clicks/glitches: each buffer's resampler filter
    // restarts fresh at every chunk boundary.
    const playCtx = new AudioContext({ sampleRate: 16000 });
    playCtxRef.current = playCtx;

    // Load AudioWorklet
    const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
    const workletUrl = URL.createObjectURL(blob);
    await micCtx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);

    const ws = new WebSocket(VOICE_URL);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      // Stay in "connecting" until the server sends {"type":"status","text":
      // "listening"} — that's the real signal the greeting has finished and
      // the mic is unmuted, not just that the socket opened.

      // Wire mic → worklet → WebSocket
      const source = micCtx.createMediaStreamSource(stream);
      sourceRef.current = source;

      const worklet = new AudioWorkletNode(micCtx, "mic-processor");
      workletRef.current = worklet;

      worklet.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
        // Always send audio - echo cancellation prevents feedback, allows interruptions
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(e.data);
        }
      };

      source.connect(worklet);
    };

    ws.onmessage = (e: MessageEvent) => {
      if (e.data instanceof ArrayBuffer) {
        // Binary data is now raw PCM16 audio from Pipecat
        playPCMChunk(e.data);
      } else if (typeof e.data === "string") {
        try {
          const msg = JSON.parse(e.data) as Record<string, unknown>;
          const text = typeof msg.text === "string" ? msg.text : "";

          switch (msg.type) {
            case "audio_start":
              // Reset PCM stream state for new audio
              pcmStreamRef.current = { queue: [], playing: false, ended: false };
              break;
            case "audio_end":
              endPCMStream();
              break;
            case "interrupt":
              stopPlayback();
              break;
            case "transcription":
              setTranscripts((prev) => [...prev, { id: crypto.randomUUID(), role: "user", text }]);
              setStatus("thinking");
              break;
            case "text":
              setTranscripts((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", text }]);
              break;
            case "status":
              if (text === "thinking") {
                setStatus("thinking");
              } else if (text === "listening") {
                setStatus("listening");
              }
              break;
            case "latency":
              console.log("[VoiceCall] Latency:", msg);
              break;
          }
        } catch { /* ignore non-JSON */ }
      }
    };

    ws.onerror = () => {
      setStatus("error");
    };

    ws.onclose = () => {
      workletRef.current?.disconnect();
      sourceRef.current?.disconnect();
      if (status !== "error") setStatus("idle");
    };
  }, [playPCMChunk, endPCMStream, stopPlayback]);

  // ── End call ──────────────────────────────────────────────────────────────
  const endCall = useCallback(() => {
    cleanup();
    setStatus("idle");
    setTranscripts([]);
  }, [cleanup]);

  const STATUS_META: Record<CallStatus, { label: string; dot: string }> = {
    idle: { label: "Ready", dot: "#8b90a7" },
    connecting: { label: "Connecting…", dot: "#fbbf24" },
    listening: { label: "Listening…", dot: "#22c55e" },
    thinking: { label: "Thinking…", dot: "#6c63ff" },
    speaking: { label: "Speaking…", dot: "#38bdf8" },
    error: { label: "Error", dot: "#f87171" },
  };
  const meta = STATUS_META[status];
  const active = status !== "idle" && status !== "error";

  const cardStyle: React.CSSProperties = {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    maxHeight: fullPage ? "calc(100vh - 80px)" : "80vh",
  };

  const card = (
    <div
      className="w-full max-w-md rounded-2xl flex flex-col overflow-hidden"
      style={cardStyle}
    >
      {/* Header */}
      <div
        className="px-5 py-4 flex items-center justify-between flex-shrink-0"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold"
            style={{ background: "var(--accent)", color: "#fff" }}
          >A</div>
          <div>
            <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Voice Call
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: meta.dot }} />
              <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {meta.label}
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          style={{ color: "var(--text-secondary)", background: "none", border: "none" }}
          className="text-lg cursor-pointer"
          aria-label="Close"
        >✕</button>
      </div>

      {/* Transcript */}
      <div
        className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-3"
        style={{ minHeight: "180px" }}
      >
        {transcripts.length === 0 && (
          <p className="text-center text-sm mt-6" style={{ color: "var(--text-secondary)" }}>
            {active ? "Speak now…" : "Press Start to begin a voice conversation."}
          </p>
        )}
        {transcripts.map((t) => (
          <div key={t.id} className={`flex ${t.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className="max-w-[85%] px-3 py-2 rounded-xl text-sm leading-relaxed"
              style={{
                background: t.role === "user" ? "var(--accent)" : "var(--surface-2)",
                color: t.role === "user" ? "#fff" : "var(--text-primary)",
                border: t.role === "user" ? "none" : "1px solid var(--border)",
              }}
            >
              {t.text}
            </div>
          </div>
        ))}
        <div ref={transcriptEndRef} />
      </div>

      {/* Controls */}
      <div
        className="px-4 py-4 flex flex-col items-center gap-2 flex-shrink-0"
        style={{ borderTop: "1px solid var(--border)" }}
      >
        {!active ? (
          <button
            onClick={startCall}
            className="px-6 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            {status === "error" ? "Retry" : "Start"}
          </button>
        ) : (
          <button
            onClick={endCall}
            className="px-6 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
            style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
          >
            End Call
          </button>
        )}
      </div>

      <p className="text-center text-xs pb-3" style={{ color: "var(--text-secondary)" }}>
        Voice calls are end-to-end — audio is not stored. Basic rate limiting applies for abuse prevention using hashed connection metadata.
      </p>
    </div>
  );

  if (fullPage) {
    return (
      <div className="w-full max-w-md px-4">
        {card}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 flex items-end sm:items-center justify-center z-50 px-4 pb-4 sm:pb-0"
      style={{ background: "rgba(0,0,0,0.6)" }}
      onClick={(e) => { if (e.target === e.currentTarget && !active) onClose(); }}
    >
      {card}
    </div>
  );
}