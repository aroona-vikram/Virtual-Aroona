# ADR 0005 — Clean-history public release

Status: Accepted

## Context

The project grew in a private repository whose history contained real
environment files (`.env.production`, `.env.development`), a live third-party
API key inside a committed `.env.example`, personal knowledge-base documents
and audit screenshots. Publishing that repository — even after deleting files
from `HEAD` — would have exposed every historical blob, plus pull requests,
issues and workflow logs.

## Options

1. Flip the existing repository to public after scrubbing history with
   `git filter-repo`/BFG.
2. Export the final tree (`git archive HEAD`) into a new repository with a
   fresh history, keep the private original as the archive.
3. Publish only a zip/tarball of the source.

## Decision

Option 2, with these rules enforced before anything became public:

- Every credential that ever existed in private history was treated as
  compromised and rotated in the hosting consoles; nothing was "just
  deleted".
- Personal/operational material (real knowledge base, audit screenshots, CA
  certificate, raw audit report) was moved to local-only storage outside the
  repository; the public tree carries placeholder `.env.example` templates
  and a fictional sample knowledge base in `sample-data/`.
- Code-level issues surfaced during the audit were fixed in the public
  tree (bundled `NEXT_PUBLIC_` secret removed, timing-safe login, stable
  React keys, parameterised production URLs) so reviewers read code that
  matches the documented security posture.

## Consequences

- The public history is one clean, reviewable line of development; no
  historical secrets, PRs or logs can leak because they were never in that
  repository's object store.
- Provenance (the real commit-by-commit story) is not public; the engineering
  narrative is preserved instead through `docs/JOURNEY.md`, the audit
  summary and these ADRs.
- The private original must stay private permanently, and its local mirror is
  treated as sensitive storage.
