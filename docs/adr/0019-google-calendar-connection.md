# 0019: Google Calendar connection

- Status: Proposed (needs the owner's approval)
- Date: 2026-12-15
- Decided by: team

## Context
Meet links were added by hand. The owner asked for them to be created automatically.

## Decision
- Ask Google only for `calendar.events`, `gmail.send` (so interview details can go from the company's own Gmail, only when the recruiter clicks Send now), `spreadsheets` (so a role's candidates can be sent to a new sheet, only when the recruiter clicks Export) and the account's email address.
- Keep the refresh token encrypted (ADR-0018). The connection belongs to the company account.
- Add no attendee to an event: the candidate is told only when the recruiter clicks Send, and only if they agreed to be contacted.
- Never put the office address in an event (ADR-0015).

## Consequences
While the Google app is in testing, only listed test users can connect and the permission ends after 7 days. Public use needs Google's verification.

## Alternatives considered
A prefilled Google Calendar link (still available): no keys, but the Meet link is added by hand.
