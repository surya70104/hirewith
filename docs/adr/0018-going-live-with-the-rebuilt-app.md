# 0018: Going live with the rebuilt app

- Status: Proposed (needs the owner's approval)
- Date: 2026-12-14
- Decided by: team

## Context
The rebuilt app (ADR-0017) keeps data in Neon. It also keeps mail, WhatsApp, LinkedIn and feed keys there, and the old app's data is in an encrypted backup repository (ADR-0002).

## Decision
- Keys of other services are encrypted with `HIRING_SECRET_KEY`, which is set only on the server, never in the database or git.
- On a public address the app does not start without `DATABASE_URL` and `HIRING_SECRET_KEY`.
- Production gets a new, empty Neon database, filled once from the live backup.
- The old app's files stay in the repository until the new one has run without trouble, so switching back is a configuration change.
- Nobody deploys without the owner's approval.

## Consequences
Losing or changing `HIRING_SECRET_KEY` means companies reconnect their mail and LinkedIn. Candidate data itself is not encrypted by the app; Neon protects it. Backups are Neon's history plus `backend/backup.py`.

## Alternatives considered
Running both apps against live data: they would drift apart. Encrypting every record: searching and sorting would stop working.

## Applies to
`backend/`, `Dockerfile.python`, `render.python.yaml`, [GO-LIVE.md](../GO-LIVE.md).
