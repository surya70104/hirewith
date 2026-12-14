# Journey 08: Take feedback from interviewers

**Goal:** every interview ends with a structured, comparable verdict from each interviewer within the same day, so selection is quick and fair.

## Today
Feedback is given verbally or on WhatsApp to Ravi and recorded as candidate notes (`POST /api/candidates/:id/note`) or as a verdict (fit / not a fit). There is no structured scorecard yet.

## Target (FEAT-022)
1. When an interview is created, Hirewith generates a **feedback link per interviewer** (no login, unguessable token, expires 7 days after the interview).
2. 30 minutes after the slot ends, the interviewer gets the link on WhatsApp/email.
3. **Scorecard** built from the role form:
   - Each must-have and hard requirement: 1-4 with evidence ("asked about delta; explained correctly").
   - Role-specific checks (content: writing quality, keywords and search intent, reader pain points; trading: F&O, margins, expiry, order types).
   - Culture: learning drive, collaboration, ownership.
   - Logistics confirmed: CTC, notice, relocation, contract acceptance.
   - Overall: Strong yes / Yes / No / Strong no + one-paragraph summary.
4. Hirewith shows all scorecards side by side on the candidate, averages per criterion, and flags disagreement.
5. Reminder at 6 pm IST if missing; the hiring desk WhatsApp is alerted when all scorecards are in.

## Interim process (until FEAT-022 ships)
After each call, the interviewer replies on WhatsApp with: verdict (Strong yes / Yes / No), 3 lines of evidence, CTC / notice / relocation confirmed. The agent records it as a note and sets the verdict. Template: `.prompts/messages/feedback-request.md`.

## Agent command
`/collect-feedback`
</content>
</invoke>
