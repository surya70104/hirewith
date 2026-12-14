# Journey 01: Onboard a client

**Goal:** a business goes from "we need to hire" to a working Hirewith workspace (and a Whhoohh HRMS workspace for the same company) in under 3 minutes, with no call needed.

## Today (shipped)
1. Client asks for access on the site (`POST /api/public/request-access`), the lead goes to the Oka Veera CRM, Ravi gets an alert.
2. Ravi shares the invite code (`HIRING_INVITE`, or one generated per client via `POST /api/admin/invites`).
3. Client registers: `POST /api/register {name, email, password, invite}` → company created on the Free plan.
4. Ravi sets the plan if needed: `POST /api/admin/plan {email, plan}` (Free, Pay per hire, Growth, Agency; `PLANS` in server.js).
5. Optional settings: Zoho Mail, WhatsApp, LinkedIn limits, public name (when the client stays anonymous in posts).
6. Seed scripts (`scripts/seed-levrox.js`, `scripts/seed-goodtotreat.js`) show how a client's roles were created in bulk.

Pain points: invite codes, a password to remember, plan set by hand, HRMS set up separately.

## Target: the simplest onboarding (FEAT-020)
One screen, four fields, one code:

| Step | Client sees | System does |
|---|---|---|
| 1 | "Hire with Whhoohh" page: company name, your name, work email, phone (WhatsApp) | Validates email domain; rate-limited |
| 2 | 6-digit code sent to email (and WhatsApp if opted in) | Passwordless; no invite code for verified work emails (admin can still require approval for free-mail domains) |
| 3 | "What are you hiring for?" with 3 choices: paste a JD, pick a template, or "talk to Whhoohh" | Creates the company on the Pay-per-hire plan (no monthly fee), creates the first role draft from the JD |
| 4 | Lands in the workspace with the role ready to publish, plus a link "Open your HRMS" | Provisions the HRMS workspace for the same company (platform `provision(tenant_id)` hook) and stores the mapping |

Rules: no credit card, no password, no call. Ravi still gets a WhatsApp alert for every new client (existing desk alerts). Clients who already have a Whhoohh HRMS login use "Sign in with Whhoohh" (shared identity) instead of steps 1-2.

## HRMS integration (see FEAT-020, ADR-0010)
- **Identity:** use the Whhoohh platform identity (planned in the platform plan: JWT with `tenant_id`, `roles[]`, cookie on `.whhoohh.com`). Until it exists, Hirewith keeps its own login and links accounts by verified work email.
- **Tenant mapping:** Hirewith `company.platformTenantId` ↔ HRMS `companies.id` via the platform `tenants` table.
- **Provisioning:** Hirewith calls the platform provisioning endpoint (or HRMS directly with a service key) to create/attach the HRMS company; idempotent on `tenant_id`.
- **Events:** Hirewith publishes `company.onboarded` and later `candidate.hired` (journey 09) through an authenticated webhook with idempotency keys.

## Decisions that apply
ADR-0010 (HRMS integration and single onboarding), ADR-0001 (no deps: the integration uses `fetch`).

## Agent command
`/onboard-client`. See [.claude/commands/onboard-client.md](../../.claude/commands/onboard-client.md).
</content>
</invoke>
