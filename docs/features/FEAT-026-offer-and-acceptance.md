# FEAT-026: Offer letter and acceptance tracking

- Status: Proposed
- Journey: 09

## Outcome
Offer terms are captured once (CTC, employment type, contract length and review date, joining date, location, manager), an offer letter is generated from the client's template, sent for e-acceptance on the candidate page, and acceptance moves the candidate to "Offer accepted" (which can trigger FEAT-021).

## Design
- `candidate.offer {ctcAnnualInr, type, contractMonths, reviewDate, joiningDate, location, managerEmail, status: draft|sent|accepted|declined, sentAt, acceptedAt}`.
- `POST /api/candidates/:id/offer`, candidate page section "Your offer" with Accept / Decline + reason.
- Template per company (Markdown with `{{fields}}`), PDF generated in browser.
