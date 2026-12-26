# Audit summary

An independent QA/engineering audit of the deployed system was performed with
Playwright browser automation (desktop, tablet and mobile breakpoints),
source inspection and manual probing. Personal details from the original
report are omitted here; what follows is the technical substance and the
state of each finding after remediation.

## Method

30 test cases covering: page loads and console health, navigation across
home/chat/voice/demo, chat round-trips and session reset, contact-form
validation and submission, grounding probes (education, experience, skills,
out-of-scope, hallucination bait, prompt injection), voice page states,
responsive layouts at 375/768/1280 px, SEO meta/canonical checks and
admin-API exposure.

## Findings and resolutions

| # | Finding | Severity | Resolution status |
| --- | --- | --- | --- |
| 1 | Agent answered out-of-scope questions (geography, algorithms) despite grounding claims | Critical | Fixed — system prompt tightened and low-similarity confidence now forces refusal/handoff |
| 2 | Raw backend validation error (`sessionId must be a UUID`) surfaced to users in the contact form | High | Fixed — client-side validation added; server errors rendered as readable messages |
| 3 | Voice page stayed in "connecting" on mic-permission failure (no timeout/error state) | Medium | Fixed — explicit error state and timeout handling |
| 4 | Missing OpenGraph/canonical SEO tags | Medium | Fixed — metadata added to the Next.js app router layout |
| 5 | Admin API documentation exposed in production | Medium | Accepted with guardrails — documentation endpoints are read-only; all mutating routes require the admin session cookie |
| 6 | Array-index React keys on chat/voice message lists | Low | Fixed — client-side stable ids assigned on append and on hydration |
| 7 | Admin password compared with plain `!==` | Low | Fixed — SHA-256 digests compared with `timingSafeEqual` |
| 8 | Dead `maxTokens` branch (identical values on both sides) | Low | Fixed — single explicit constant |
| 9 | Internal analytics endpoint callable from the browser with a bundled `NEXT_PUBLIC_` secret | Medium | Fixed — browser call removed; endpoint is server-to-server with `X-Internal-Token`; chat sessions summarised by the scheduler |
| 10 | No unit tests around retrieval ranking | Medium | Open — tracked in [`ROADMAP.md`](ROADMAP.md) and [`TESTING.md`](TESTING.md) |

## Residual quality scores (post-fix re-check)

Visual design, responsiveness, navigation and performance remained strong
through remediation; chatbot grounding moved from the weakest dimension to
passing on all scripted probes after the prompt and confidence-threshold
changes. Chatbot accuracy on experience questions (cross-chunk synthesis)
remains the hardest retrieval case and is covered by diagnostics scripts and
the roadmap's chunk-size/hybrid-search work.

## How to re-run

The audit's probe categories are reproducible from
[`TESTING.md`](TESTING.md) (grounding probes section) and
`scripts/test-production-auth.sh` for the session-cookie and authorisation
checks.
