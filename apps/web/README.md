# Virtual Aroona — Frontend

Next.js 16 application providing the public chat and voice experience, plus the protected admin workspace for the Virtual Aroona portfolio agent.

---

## Table of Contents

- [Responsibilities](#responsibilities)
- [Application structure](#application-structure)
- [Public experience](#public-experience)
- [Voice call architecture](#voice-call-architecture)
- [Admin workspace](#admin-workspace)
- [API communication](#api-communication)
- [Styling and design system](#styling-and-design-system)
- [Environment variables](#environment-variables)
- [Local development](#local-development)
- [Production build and deployment](#production-build-and-deployment)

---

## Responsibilities

The frontend is a stateless presentation layer — all business logic, persistence, and AI processing live in the backend and voice service. The frontend owns:

- **Public user experience** — landing, text chat, and voice conversation pages.
- **Browser audio pipeline** — microphone capture, PCM streaming, gapless playback via AudioContext scheduling.
- **Admin workspace** — protected management screens for every operational concern.
- **Session continuity** — carries `sessionId` across chat turns for conversation history.
- **Handoff form** — collects contact details when the AI signals low confidence or the user requests human contact.

---

## Application structure

```
frontend/
├── app/
│   ├── layout.tsx              # Root layout — metadata, global CSS import
│   ├── page.tsx                # Landing page — identity card + mode selector
│   ├── globals.css             # CSS custom properties (design tokens), base reset
│   │
│   ├── chat/
│   │   └── page.tsx            # Text chat interface
│   │
│   ├── voice/
│   │   └── page.tsx            # Voice call page (hosts VoiceCall in fullPage mode)
│   │
│   ├── components/
│   │   └── VoiceCall.tsx       # Complete voice call component
│   │
│   └── admin/
│       ├── layout.tsx          # Admin layout — wraps all admin pages in AdminShell
│       ├── page.tsx            # Admin overview / redirect
│       ├── login/
│       │   └── page.tsx        # Admin login form
│       ├── analytics/
│       │   └── page.tsx        # Chat session analytics
│       ├── knowledge/
│       │   └── page.tsx        # Knowledge base management
│       ├── data-sources/
│       │   └── page.tsx        # Data source status
│       ├── handoffs/
│       │   └── page.tsx        # Handoff request review
│       ├── playground/
│       │   └── page.tsx        # RAG debug playground
│       ├── system-prompt/
│       │   └── page.tsx        # Chat system prompt editor
│       ├── voice-analytics/
│       │   └── page.tsx        # Voice session and latency analytics
│       ├── voice-system-prompt/
│       │   └── page.tsx        # Voice system prompt editor
│       ├── session-analytics/
│       │   └── page.tsx        # Cross-channel session analytics
│       ├── components/
│       │   └── AdminShell.tsx  # Navigation sidebar + page wrapper
│       └── lib/
│           └── api.ts          # Credentialed admin fetch helpers
│
├── public/                     # Static assets
├── next.config.ts              # Next.js configuration (Turbopack)
├── postcss.config.mjs          # PostCSS + Tailwind CSS 4
├── tsconfig.json               # TypeScript configuration
└── package.json
```

---

## Public experience

### Landing page (`/`)

Displays Aroona's identity card (initial avatar, name, subtitle) and two mode-selection buttons that navigate to `/chat` and `/voice`. No API calls on this page.

### Text chat (`/chat`)

Features:
- Message history rendered in the conversation view with markdown support (`react-markdown`).
- Session ID generated on first message and carried on all subsequent requests for conversation history continuity.
- Thinking / loading state with visual indicator while awaiting the backend response.
- Source attribution displayed under each AI response (document titles from the knowledge base).
- **Handoff flow** — when `needsHandoff: true` is returned by the backend, a contact form appears asking for name, email, and an optional message. The form submits to `POST /handoff`.
- Error handling with user-visible messages for network failures.

### Voice page (`/voice`)

Renders `VoiceCall` in `fullPage` mode — the same component used in modal context, but sized to fill the page without an overlay.

---

## Voice call architecture

`VoiceCall.tsx` is a self-contained component managing the complete browser-side audio pipeline. It has no external library dependencies beyond the browser's Web Audio API and WebSocket API.

### Audio pipeline overview

```
Microphone
    │
    ▼ getUserMedia()
MediaStreamAudioSourceNode  (micCtx @ 16 kHz)
    │
    ▼ connect()
AudioWorkletNode ("mic-processor")
    │  Converts Float32 samples → Int16 PCM in 512-sample chunks
    ▼ port.postMessage()
WebSocket.send(ArrayBuffer)   ──────────────────────────► Voice service /ws
                                                               │
                              ◄────────────── binary PCM16 ──┘
AudioBufferSourceNode         (playCtx @ 16 kHz)
    │  Scheduled at exact AudioContext clock time (gapless)
    ▼
Speaker output
```

### AudioWorklet mic processor

The worklet runs on a separate audio thread (not the main JS thread) and converts Float32 samples from the Web Audio API into Int16 PCM — the format expected by Deepgram STT and Silero VAD in the voice service.

```javascript
// Accumulates 512 samples, then sends an ArrayBuffer over the message port.
// 512 samples at 16 kHz = 32ms chunks — the optimal size for Silero VAD.
class MicProcessor extends AudioWorkletProcessor {
  process(inputs) {
    // Float32 → Int16 conversion with clipping protection
    // Sends exactly 512-sample chunks via this.port.postMessage()
    return true;
  }
}
```

The worklet code is inlined as a string, converted to a Blob URL, and loaded via `audioWorklet.addModule()`. This avoids needing a separate worklet file in `public/`.

### Gapless PCM playback

Deepgram TTS sends back raw Int16 PCM audio chunks over the WebSocket. Chaining playback via `source.onended` callbacks introduces audible gaps between chunks because the JS callback has jitter. Instead, each chunk is scheduled at an exact `AudioContext` clock time:

```typescript
// nextStartTimeRef tracks when the previous chunk ends on the audio clock.
const startAt = Math.max(nextStartTimeRef.current, ctx.currentTime);
source.start(startAt);
nextStartTimeRef.current = startAt + audioBuffer.duration;
```

Both the mic context and playback context are created at exactly 16 kHz to match the Deepgram stream sample rate. This avoids per-chunk browser resampling, which was the source of click/glitch artifacts at chunk boundaries.

### Interruption handling

When the user starts speaking while the bot is playing audio, the voice service sends `{"type": "interrupt"}` over the WebSocket. The client handles this by:
1. Incrementing `playbackGenerationRef` — all in-flight `source.onended` callbacks check this value and become no-ops.
2. Calling `currentSrcRef.current.stop()` to halt the playing audio immediately.
3. Resetting `pcmStreamRef` state.
4. Setting status to `"listening"`.

### Playback-done signal

When the last scheduled audio chunk finishes playing (`source.onended` fires after the stream has ended), the client sends `{"type": "playback_done"}` to the voice service. This clears the echo guard immediately on the server side, allowing the user to speak sooner than the fixed grace timeout would allow.

### Call state machine

| State | Meaning |
|---|---|
| `idle` | Not connected. Start button shown. |
| `connecting` | WebSocket open, awaiting first `status: listening` from server. |
| `listening` | Connected and ready — mic is live. |
| `thinking` | Transcription received, awaiting LLM + TTS response. |
| `speaking` | Bot audio is playing. |
| `error` | Connection or mic error. Retry button shown. |

### Cleanup

`cleanup()` is a `useCallback` that disconnects all Web Audio nodes, stops the MediaStream tracks, closes both AudioContexts, and closes the WebSocket. It is registered as a `useEffect` cleanup on unmount and is called explicitly by the "End Call" button. The worklet's `onmessage` handler only sends over the socket when `readyState === WebSocket.OPEN`, so there is no race condition between cleanup and pending audio chunks.

---

## Admin workspace

All admin pages live under `/admin` and are wrapped by `AdminShell.tsx`, which renders the navigation sidebar and handles the `401 → /admin/login` redirect pattern via the `AuthError` exception from `api.ts`.

### AdminShell (`app/admin/components/AdminShell.tsx`)

Provides the navigation sidebar with links to all admin screens. On 401 responses from any admin API call, the shell catches the `AuthError` and redirects to `/admin/login`.

### API helper (`app/admin/lib/api.ts`)

Two functions used by all admin pages:

```typescript
// Low-level: always sends credentials: 'include' for session cookie
adminFetch(path: string, init?: RequestInit): Promise<Response>

// High-level: throws AuthError on 401, throws Error with message on other failures,
// returns parsed JSON on success
adminJson<T>(path: string, init?: RequestInit): Promise<T>
```

`FormData` bodies are detected automatically — `Content-Type` is not forced in that case so the browser can set the correct `multipart/form-data` boundary.

### Admin screens summary

| Screen | Route | Key interactions |
|---|---|---|
| Login | `/admin/login` | Password form, sets session cookie |
| Overview | `/admin` | Key metric cards |
| Analytics | `/admin/analytics` | Session table, low-confidence queries, session drill-down |
| Knowledge | `/admin/knowledge` | File upload, manual entry, edit, delete by chunk or by source file |
| Data Sources | `/admin/data-sources` | Connection status of knowledge integrations |
| Handoffs | `/admin/handoffs` | Review contact requests, update status |
| Playground | `/admin/playground` | Test RAG queries, inspect retrieved chunks and similarity scores |
| System Prompt | `/admin/system-prompt` | Edit and save the live chat system prompt |
| Voice Analytics | `/admin/voice-analytics` | Voice session list, latency breakdown, unanswered turns |
| Voice Prompt | `/admin/voice-system-prompt` | Edit and save the live voice system prompt |
| Session Analytics | `/admin/session-analytics` | Cross-channel intent, topic, sentiment, and outcome analysis |

---

## API communication

The frontend communicates with two backend services:

### Backend (`NEXT_PUBLIC_API_URL`)

All requests use the `adminFetch` / `adminJson` helpers for admin screens. Public pages use `fetch` directly. All requests include `credentials: 'include'` where session cookies need to be sent.

Base URL defaults to `http://localhost:3000` in development and is configured via `NEXT_PUBLIC_API_URL` in production.

### Voice service (`NEXT_PUBLIC_VOICE_SERVICE_URL`)

`VoiceCall.tsx` connects directly to the voice service WebSocket:
```typescript
const VOICE_URL = process.env.NEXT_PUBLIC_VOICE_SERVICE_URL || 'ws://localhost:7860/ws';
const ws = new WebSocket(VOICE_URL);
ws.binaryType = 'arraybuffer';
```

Binary frames are raw PCM16 audio. Text frames are JSON control messages — see the wire protocol section in the voice service README.

---

## Styling and design system

Tailwind CSS 4 is used for layout and spacing utilities. All color and surface values are defined as CSS custom properties in `globals.css` and referenced throughout components via `var(--token-name)`.

Core design tokens:

```css
--background       /* Page background */
--surface          /* Card / panel background */
--surface-2        /* Secondary surface (bot message bubbles) */
--border           /* Border color */
--text-primary     /* Primary text */
--text-secondary   /* Muted / label text */
--accent           /* Brand accent — buttons, avatars, active indicators */
```

This means theme changes (e.g., dark/light mode toggle) require only updating the custom property values, not touching individual component markup.

Status indicator dots in `VoiceCall` use inline hex colors tied to the `CallStatus` state machine for precise, context-specific color mapping rather than generic utility classes.

---

## Environment variables

```env
# ── Backend connection ────────────────────────────────────────────────────────
NEXT_PUBLIC_API_URL=https://your-backend.onrender.com
# Default: http://localhost:3000

# ── Voice service connection ──────────────────────────────────────────────────
NEXT_PUBLIC_VOICE_SERVICE_URL=wss://your-voice-service.onrender.com/ws
# Default: ws://localhost:7860/ws
```

Both variables are prefixed with `NEXT_PUBLIC_` so they are inlined at build time and available in the browser. There are no server-side-only environment variables in the frontend.

**Production note:** The voice service URL must use `wss://` (WebSocket Secure) in production. The backend URL must use `https://`. The browser will block mixed-content connections from an HTTPS page to `ws://` or `http://` endpoints.

---

## Local development

```bash
# Install dependencies
npm install

# Start dev server with Turbopack on port 3001
npm run dev

# Production build
npm run build

# Start production server (after build)
npm run start

# Lint
npm run lint
```

The dev server runs on `http://localhost:3001` (port 3001 to avoid conflict with the backend on 3000). The production server also uses port 3001.

The backend and voice service must be running for any API features to work. See the root README for instructions on starting all three services together.

---

## Production build and deployment

The application deploys to Vercel as a standard Next.js app.

**Vercel configuration:**
- Framework preset: Next.js
- Build command: `npm run build`
- Output directory: `.next`
- Root directory: `frontend`
- Environment variables: set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_VOICE_SERVICE_URL` in the Vercel project settings.

**Important:** Both environment variables must be set in Vercel before building — they are baked into the static bundle at build time, not injected at runtime.

The frontend has no server-side data fetching dependencies and no Node.js backend of its own. It is a pure client-rendered application with all API calls going to the NestJS backend and voice service.
