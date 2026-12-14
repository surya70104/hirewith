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
- [x] Candidate actions, pipeline, journey, messages (recorded, not sent), Q&A, assignment, candidate conversation
- [ ] Compare, resume review workspace, bulk "invite to conversation", job description check (with stage 5)
- [x] Upload and templates, office map, post and share, job description check, LinkedIn posting
- [ ] Calendar, interviews, email and WhatsApp settings
- [ ] Admin page, pricing, request access

Different from the current app on purpose: the Google Jobs markup carries no salary (ADR-0008). Confirmation and alert messages come with stage 3.

LinkedIn: set `HIRING_LI_CLIENT_ID` and `HIRING_LI_CLIENT_SECRET` in `.env`, and add `<address>/api/linkedin/auth/callback` to the LinkedIn app.
