# 0010: Integrate with Whhoohh HRMS: one onboarding and a handover on hire

- Status: Proposed
- Date: 2026-12-11

## Context
Clients that hire through Hirewith also need attendance, leave and payroll. Whhoohh HRMS (hrms.whhoohh.com, repo `whhoohh/HRMS-whoohhpath`: React + Vite, Express 5 + pg on Neon, `companies` table, JWT auth, Resend email) is a separate product. The Whhoohh platform plan (repo `whhoohh/whhoohh`, docs/PLATFORM-PLAN.md) proposes one identity, a `platform.tenants` table, product `provision(tenant_id)` hooks and an outbox with authenticated webhooks and idempotency keys. None of the platform layer is built yet.

## Decision
1. **One onboarding.** A client signs up once (FEAT-020) and gets both a Hirewith company and an HRMS company. Hirewith stores `company.platformTenantId` and `company.hrmsCompanyId`.
2. **Contract-first integration.** Hirewith talks to the HRMS through a small, versioned HTTP contract with a service key (`HRMS_API_URL`, `HRMS_SERVICE_KEY`), not by sharing a database. When the platform layer ships, the same calls move behind platform provisioning and the outbox without changing Hirewith's journeys.
3. **Events, idempotent.** Hirewith emits `company.onboarded` and `candidate.hired` with an `Idempotency-Key` (the Hirewith id); retries with backoff; failures surface as admin alerts.
4. **Hand over on Joined** (configurable to "offer accepted"): the HRMS creates a pre-joiner/employee (FEAT-021).
5. Until the HRMS exposes these endpoints, Hirewith shows "Open your HRMS" as a link and the handover is a manual export (CSV/JSON of the joiner).

## Open items for the HRMS team
- Confirm the employee / pre-joiner creation API and required fields.
- Confirm whether the HRMS "recruitment" module exists and whether Hirewith replaces it.
- Issue a service key scoped to "create company, create pre-joiner".
- Rotate the credentials that the platform plan flags as committed to HRMS git history.

## Consequences
Two products stay independently deployable; integration is testable with a stub server (as done for Zoho and WhatsApp in `test/`).
