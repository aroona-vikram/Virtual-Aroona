# Vision

## Problem

A résumé answers "what has this person done" only in aggregate. A recruiter or
hiring manager who wants to probe — "how did they actually build that voice
agent?", "what breaks at scale?", "do they think about security?" — has to take
the résumé's word for it. Static portfolios have the same ceiling: they
demonstrate output, not judgement.

## Solution

Virtual Aroona is a portfolio that interrogates itself. A visitor can ask the
agent anything about its author's experience in natural language — or out loud
on a voice call — and receive answers grounded strictly in a curated knowledge
base, with the retrieved sources cited inline. When the agent does not know,
it says so and offers a contact handoff instead of hallucinating.

The system is also the demonstration. Retrieval quality, latency, rate
limiting, session analytics and an admin panel for live knowledge edits are
engineering problems solved in the open; the code, the decision records and
the audit summary are part of the product.

## Audience

- Recruiters and hiring managers evaluating full-stack/AI engineering depth.
- Engineers looking for a reference implementation of a small, complete RAG
  system with a voice channel sharing the same backend.
- The author, who uses the admin analytics to see which questions real
  visitors ask and where the knowledge base needs work.

## Goals

1. Every answer is grounded; confidences below threshold trigger an honest
   handoff rather than a plausible guess.
2. Two channels (text, voice) with one backend, one knowledge base, one
   retrieval path — no duplicated RAG logic.
3. Operable without redeploying: knowledge and prompts editable through the
   admin panel, ingestion reproducible from scripts.
4. Cheap to run on free/low-cost tiers (Render, Vercel, Aiven, free-tier LLMs)
   with abuse controls that cap spend.
5. The repository itself reads like senior work: docs set, ADRs, audit trail,
   CI.

## Non-goals

- General-purpose question answering about the world; the agent is scoped to
   the knowledge base by design.
- Multi-tenant deployment or per-user accounts; single-operator admin access
   is deliberate.
- Human avatar video streaming; audio-only voice keeps the service inside
   free-tier resource limits.
- Being an LLM framework — no abstraction over model providers beyond the
   two call sites that exist.

## Success measures

- Out-of-scope probes are refused or handed off, not answered (see
  `docs/AUDIT.md`, test cases TC-18/TC-19).
- A visitor can understand the system in two minutes from the README and run
  it locally from `docs/SETUP.md` alone.
- Session analytics surface the questions visitors actually ask, feeding
  knowledge-base iterations rather than guesswork.
