# FEAT-021: Hired candidate becomes an HRMS pre-joiner

- Status: Proposed
- Journey: 09
- ADRs: 0010

## Problem
After selection, the joiner's details are re-typed into the HRMS.

## Outcome
Moving a candidate to Joined (or Offer accepted, per company setting) creates the pre-joiner in the client's HRMS within a minute, exactly once.

## Design
- Trigger: stage move to `hired` (setting `company.settings.hrmsHandoverAt = 'hired' | 'offer-accepted'`).
- `POST {HRMS_API_URL}/integrations/hirewith/prejoiners`, `Idempotency-Key: <candidate id>`, body:
  `{hrmsCompanyId, hirewithCandidateId, name, email, phone, roleTitle, department, employmentType: 'contract'|'permanent', ctcAnnualInr, joiningDate, workLocation, managerEmail, resume: {fileName, mimeType, base64} | null, notes}`.
- Offer fields (CTC, joining date, employment type) come from FEAT-026; until then a small form appears on the move-to-Hired action.
- Response `{hrmsEmployeeId, url}` stored on the candidate; history entry "Handed over to HRMS".
- Fallback when HRMS isn't configured: "Download joiner file" (JSON + resume).

## Acceptance criteria
- [ ] One create per candidate even if moved to Hired twice.
- [ ] Failure is retried and visible in admin alerts; the stage move itself never fails because of HRMS.
- [ ] Billing (pay-per-hire) is logged as today.

## Tests
`test/hrms.test.js` with a stub.
