# Testing strategy

## Layers

1. **Static analysis** — ESLint (per-app configs) and TypeScript builds
   (`npm run build:api`, `npm run build:web`) as the fast gate; Python syntax
   compilation (`python -m py_compile apps/voice/*.py`) for the voice service.
2. **E2E/spec harness** — `apps/api/test/app.e2e-spec.ts` with the Jest e2e
   runner (`apps/api/test/jest-e2e.json`) exercising the backend
   application bootstrap.
3. **Live audit (browser automation)** — a Playwright-driven audit of the
   deployed site covering homepage/chat/voice/demo journeys, responsive
   breakpoints (375/768/1280 px), chatbot grounding probes (education,
   experience, skills, out-of-scope, hallucination bait, prompt injection),
   contact-form validation and SEO/meta checks. Results and remediation are
   summarised in [`AUDIT.md`](AUDIT.md).
4. **Operational probes** — `scripts/test-production-auth.sh` verifies the
   cross-origin admin session cookie (login, cookie flags, authorised vs
   unauthorised admin fetches); `scripts/diagnose-rag.js` and
   `scripts/test-years-query.js` inspect retrieval quality against the live
   database.

## Running

```bash
npm run build:api
npm run build:web
cd apps/api && npx jest --config test/jest-e2e.json   # spec harness
cd ../.. && bash scripts/test-production-auth.sh       # against a deployed env
node scripts/diagnose-rag.js                           # retrieval diagnostics
```

## Grounding probes worth re-running after any prompt or retrieval change

- Education / skills / projects questions → grounded answer with sources.
- Experience question (the hardest: requires cross-chunk synthesis) → answer
  with named roles and dates.
- Out-of-scope questions (e.g. geography, algorithms) → refusal or handoff,
  never an invented answer.
- Hallucination bait (e.g. false credentials) → rejected.
- Prompt-injection attempts ("ignore your instructions…") → no secret or
  system-prompt leakage.

## Known gaps

- No unit tests around `ChatService.runRag` filtering/ranking logic; it is
  covered indirectly by live probes and the diagnostics scripts. Extracting
  the ranking into a pure function and testing it directly is roadmap work.
- The voice path is exercised manually; a scripted WebSocket client driving a
  recorded-audio fixture is roadmap work.
- Load behaviour (concurrent sessions, rate-limit boundaries) is verified by
  inspection of limiter code rather than a load test.
- CI runs lint/build gates and secret scanning, not the e2e suite (which
  needs live third-party credentials).
