# FEAT-022: Interviewer feedback scorecards

- Status: Proposed
- Journey: 08

## Problem
Feedback arrives as WhatsApp voice notes and memories; candidates can't be compared fairly.

## Outcome
Within 6 hours of each interview, every interviewer has submitted a structured scorecard; the candidate panel shows them side by side.

## Design
- `interview.interviewers: [{name, email, phone, token}]`.
- Feedback page `/f/<token>` (no login, expires 7 days after the slot). Criteria generated from the role: each must-have and hard requirement, role checks (content: writing quality, keywords & search intent, reader pain points; trading: F&O, margins, expiry, order types), culture (learning drive, collaboration, ownership), logistics (CTC, notice, relocation, contract OK). Each 1-4 with an evidence line; overall Strong yes / Yes / No / Strong no; summary.
- `POST /api/public/feedback/:token`. Stored in `interview.feedback[]`; history entry; sets a suggested verdict.
- Reminders: link sent 30 minutes after the slot ends (WhatsApp template / email); nudge at 18:00 IST; desk alert when all are in.

## Acceptance criteria
- [ ] Interviewer can submit on a phone in under 3 minutes.
- [ ] Averages per criterion and disagreement flag (>1.5 points apart) shown on the candidate.
- [ ] Link expires; resubmission updates, doesn't duplicate.
