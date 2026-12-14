# Hirewith rebuild: Python, React, Neon (ADR-0017)

The current app (`server.js`, `public/`) is still the complete one. This is being built beside it.

## Run (PowerShell)
    cd backend
    python -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
    .\.venv\Scripts\python -m uvicorn app.main:app --port 8000

Build the screens once, and again after changing them: `cd frontend; npm install; npm run build`.
Open http://localhost:8000. While editing screens, `npm run dev` in `frontend/` serves them on port 5173.
http://localhost:8000/docs lists and tries every API call (only when the address is localhost).

## Database
Without settings a local SQLite file `backend/dev.db` is used. For Neon, copy `.env.example` to `.env` and set `DATABASE_URL`.

## Bring over existing data
    .\.venv\Scripts\python import_json.py ..\data\db.json

## Tests
    .\.venv\Scripts\python -m pytest tests

Set `TEST_DATABASE_URL` to run them against PostgreSQL.

## Ported so far
- [x] Accounts, sign-in, change password
- [x] Roles: list, create, edit, close, delete, plan limits
- [x] Apply page, candidate page (status, resume, knowledge questions, withdraw), resumes, scoring, applicant list
- [x] Candidate actions, pipeline, journey, messages, Q&A, assignment, candidate conversation
- [x] Bulk "invite to conversation" and job description check
- [x] Resume review and compare, saved keywords, candidate briefs, summary cards, badges, role templates (screens match the old app)
- [x] Upload and templates, office map, post and share, job description check, LinkedIn posting
- [x] Interviews, calendar and feed; email (Zoho Mail, Resend) and WhatsApp sending; hiring-desk alerts
- [x] Sourcing (searches, agent, approval queue), import, LinkedIn connection tracker, API key
- [x] Admin page, pricing, request access, CRM leads, encrypted keys, backup and data move

Different from the current app on purpose: the Google Jobs markup carries no salary (ADR-0008). Saved feed and GitHub keys are not sent back to the browser. A feed source for the sourcing agent must be a public https address.

Messages are sent only once a sender is connected under Messaging settings; until then they wait in the outbox.
Keys saved there are encrypted when `HIRING_SECRET_KEY` is set (required on a public address).

Going live: [docs/GO-LIVE.md](../docs/GO-LIVE.md). Staff console: `/admin`, with `HIRING_ADMIN_KEY`.

LinkedIn: set `HIRING_LI_CLIENT_ID` and `HIRING_LI_CLIENT_SECRET` in `.env`, and add `<address>/api/linkedin/auth/callback` to the LinkedIn app.
