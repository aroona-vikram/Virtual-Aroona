# ADR 0003 — Retrieval confidence as behavioural control

Status: Accepted

## Context

A portfolio agent must not invent facts about its subject. Retrieval returns
cosine similarity scores, and the LLM will happily answer from priors when
context is weak unless the pipeline intervenes.

## Options

1. Prompt-only grounding ("answer only from context") and hope.
2. Hard retrieval gates (answer only if similarity exceeds a threshold).
3. Soft gate: confidence threshold plus contact-intent detection choose
   between answering and offering a handoff.

## Decision

Option 3. Top-chunk similarity below `LOW_CONFIDENCE_THRESHOLD`, or a question
matching handoff phrases, sets `needsHandoff` with reason
(`low_confidence` / `user_requested`). The frontend renders a contact form in
place of an answer; submissions persist server-side for admin review.

## Consequences

- Hallucination bait and out-of-scope questions fail visibly and usefully
  (an offer to talk to a human) instead of producing plausible fiction.
- Threshold tuning is now a product lever: too high wastes good context,
  too low invites weak answers. It is adjusted from audit probes and the
  RAG diagnostics script.
- Handoff telemetry doubles as a knowledge-gap signal: which real visitor
  questions the knowledge base cannot yet support.
