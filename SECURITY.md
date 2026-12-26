# Security Policy

## Supported versions

The `main` branch of this repository receives security fixes.

## Reporting a vulnerability

Email **aroonavikram@gmail.com** with the subject `security: virtual-assistant`.
Include reproduction steps and, where relevant, the endpoint involved. Please
do not open a public GitHub issue for suspected vulnerabilities. I aim to
acknowledge reports within 72 hours.

## Security model

- **Public endpoints** — `POST /chat`, `POST /handoff`, `GET /health` and
  `POST /voice/log-turn` require no authentication. They are rate-limited
  per IP (hashed with a server-side salt) and bounded by per-session turn
  limits so a single visitor cannot drive unbounded LLM spend.
- **Internal endpoints** — `POST /admin/trigger-session-analysis` accepts
  server-to-server calls only, authenticated by the `X-Internal-Token`
  header matching `INTERNAL_API_SECRET`. Browser clients never hold this
  secret; chat-session analysis runs through the backend scheduler instead.
- **Admin endpoints** — protected by an express-session cookie (`aroona.sid`,
  `httpOnly`, `secure`, `sameSite: none` in production) obtained via
  `POST /admin/login`. Login compares SHA-256 digests with
  `crypto.timingSafeEqual`.
- **Secrets handling** — all credentials are environment variables. Each app
  ships a `.env.example` containing placeholders only. Real `.env` files are
  git-ignored, and production values live exclusively in the hosting
  consoles (Vercel, Render, Aiven). Any credential that ever touched a
  private branch is treated as compromised and rotated before release.
- **Transport** — Postgres connections are TLS-encrypted; the Aiven CA
  certificate can be injected via `DB_CA_CERT` for full verification.

## Known limitations

- The admin login uses a single shared password rather than per-user
  accounts with hashed credentials; acceptable for a single-operator
  portfolio service, documented as a roadmap item.
- The public chat endpoint is intentionally open so visitors can talk to the
  agent; abuse is bounded by rate limits, not eliminated.
