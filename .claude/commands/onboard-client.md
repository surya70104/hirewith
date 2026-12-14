---
description: Journey 01 - set up a new client company in Hirewith (and HRMS when available)
argument-hint: <company name> <admin email>
---
Onboard the client "$ARGUMENTS" following docs/journeys/01-onboard-client.md and docs/OPERATING-RULES.md.
1. Check docs/clients/ for an existing folder; if none, create docs/clients/<slug>/README.md from the Levrox headings and fill what the owner told you (public name / anonymity, city, decision maker).
2. Create the workspace: admin invite (`POST /api/admin/invites`) or, once FEAT-020 ships, the one-step onboarding. Never type passwords; the client sets their own.
3. Set the plan only if the owner said which (`POST /api/admin/plan`).
4. HRMS: if `HRMS_API_URL` is configured, confirm the HRMS workspace exists; else give the client the "Open your HRMS" link and note it in the client file.
5. Report: what was created, the login link, and open questions. Record any new decision as an ADR.
