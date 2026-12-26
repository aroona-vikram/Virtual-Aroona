# Contributing

Issues and pull requests are welcome. This is primarily a portfolio project,
so the bar for merged changes is "makes the demo or the engineering story
clearly better".

## Workflow

1. Fork, then create a branch from `main`:
   `git checkout -b feat/short-description`.
2. Keep changes scoped to one concern per pull request.
3. Verify before opening the PR:
   - `npm run build:api` and `npm run build:web` succeed from the repo root.
   - `python -m py_compile apps/voice/*.py` succeeds (for voice changes).
   - `npx eslint .` inside the app you touched passes.
4. Open the pull request against `main` with: what changed, why, and how you
   verified it (commands run and their outcome).

## Commit style

Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`) with a
subject line under ~70 characters. Example: `fix: return 400 with a readable
message when sessionId is not a UUID`.

## Code conventions

- TypeScript apps follow their existing `eslint.config.mjs` and Prettier
  setups; do not reformat untouched code.
- The voice service is standard Python with type hints where present.
- Never commit real credentials, database dumps or personal data. Use the
  `.env.example` placeholders as the pattern for any new configuration.

## Reporting security issues

See [SECURITY.md](SECURITY.md) — do not use public issues for vulnerabilities.
