# 0012: Docs, prompts and agent config live in the repo

- Status: Accepted
- Date: 2026-12-11
- Decided by: Ravi

## Context
Work was being run by an AI agent on one laptop, with rules in local agent memory, scripts in temp folders and scheduled tasks in the user profile. The repo is being handed to developers and the laptop may be formatted.

## Decision
- Rules → `docs/OPERATING-RULES.md` and ADRs. Journeys → `docs/journeys/`. Features → `docs/features/` (FEAT files). Runbooks → `docs/playbooks/` and `docs/AGENT.md`. Client bars → `docs/clients/`.
- Prompts and message templates → `.prompts/`. Agent slash commands → `.claude/commands/`. Scheduled-agent instructions → `.claude/scheduled/`.
- Helper scripts → `tools/`.
- Nothing needed to run the business lives only on a laptop. Secrets live in the password manager and Render env vars, never in git.

## Consequences
New developers and new agent sessions start from `CLAUDE.md` with full context.
