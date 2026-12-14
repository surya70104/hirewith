# FEAT-020: One-step client onboarding, shared with Whhoohh HRMS

- Status: Proposed
- Journey: 01
- ADRs: 0010

## Problem
Clients need an invite code from Ravi, a password, a plan set by hand, and a separate HRMS setup. It takes a call and days.

## Outcome
A new client goes from landing page to a workspace with a draft role in under 3 minutes, with no call, and has an HRMS workspace for the same company.

## Design
**UI** (`public/start.html`): one screen, fields: company name, your name, work email, WhatsApp number. Then a 6-digit code screen. Then "What are you hiring for?" (paste JD / pick template / talk to us).

**API**
- `POST /api/onboard/start {company, name, email, phone}` → sends code (email via Resend/Zoho; WhatsApp template if opted in). Rate limit 5 per hour per IP and per email.
- `POST /api/onboard/verify {email, code}` → creates company on `perhire` plan if new (no invite for verified work-email domains; free-mail domains go to the admin approval queue), sets session cookie, returns `{company, next: "role"}`. Existing email → signs in (passwordless).
- `POST /api/onboard/role {jdText | templateId}` → draft role (FEAT-027 parser).
- Background: `provisionHrms(company)` (below). Admin WhatsApp alert "New client: ...".

**HRMS provisioning** (env `HRMS_API_URL`, `HRMS_SERVICE_KEY`; skipped with a warning if unset):
- `POST {HRMS_API_URL}/integrations/hirewith/companies` with header `Authorization: Bearer <service key>`, `Idempotency-Key: <hirewith company id>`; body `{hirewithCompanyId, name, adminEmail, adminName, phone}` → `{hrmsCompanyId, loginUrl}`.
- Store `company.hrmsCompanyId`, show "Open your HRMS" (loginUrl). Retry with backoff (1m, 5m, 30m, 2h); after that create an admin alert.
- When the Whhoohh platform identity ships, replace with platform `tenants` + `provision(tenant_id)` and "Sign in with Whhoohh"; Hirewith keeps `platformTenantId`.

**Data**: `company.loginMethod ('password'|'code')`, `company.platformTenantId`, `company.hrmsCompanyId`, `company.onboardedAt`.

## Acceptance criteria
- [ ] New work email → code → workspace + draft role in one flow, no invite code, no password.
- [ ] Same email again → signs in, no duplicate company.
- [ ] HRMS stub receives exactly one create call per company even after retries and restarts.
- [ ] HRMS down → onboarding still succeeds; admin sees a retrying alert.
- [ ] Existing password logins keep working.

## Tests
`test/onboarding.test.js` with an HRMS stub server (pattern: `test/zoho.test.js`).

## Dependencies
HRMS team: endpoint + service key (see ADR-0010 open items).
