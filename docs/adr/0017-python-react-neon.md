# 0017: Rebuild with a Python backend, a React frontend and Neon (PostgreSQL)

- Status: Proposed (needs the owner's approval)
- Date: 2026-12-14
- Decided by: team
- Supersedes: 0001 (once accepted)

## Context
The app is one Node file with a JSON file as its database (ADR-0001). The team wants Python, React and a managed database.

## Decision
FastAPI and SQLAlchemy in `backend/`, React (Vite) in `frontend/`, PostgreSQL on Neon. Build in stages beside the current app, keeping the same API paths and password format. The current app stays the live one until the new one does everything it does.

## Consequences
Data survives restarts and several people can work on the code. The project now has dependencies to keep up to date, and every feature has to be ported and re-tested.

## Alternatives considered
Keeping Node and adding Neon only: much less work, but not the stack the team asked for.

## Applies to
All journeys. `server.js` and `public/` until the switch.
