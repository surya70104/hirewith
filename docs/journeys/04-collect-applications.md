# Journey 04: Collect applications

**Goal:** every interested person ends up as one candidate record in the right role, with consent, source and a score with reasons.

## Ways in
| Source | Path | Tag |
|---|---|---|
| Apply page | `POST /api/public/apply/:slug` (consent checkbox, resume or link, screening answers) | `apply-page:<src>` |
| LinkedIn Easy Apply | Export CSV → Role > Import > LinkedIn applicants, or agent `POST /api/roles/:id/linkedin-applicants` | `linkedin-apply` |
| LinkedIn free job listing | Applicants tab on LinkedIn; move strong ones in the same way | `linkedin-apply` |
| CSV / bulk | `POST /api/roles/:id/import` (confirm consent) | `import` |
| Agent sourcing | `POST /api/roles/:id/capture` (needs outreach approval before any message) | `portal:<name>` |
| Resumes downloaded from LinkedIn | `tools/upload-resumes.js` (files named `hw_<candidateToken>_*.pdf`) | – |

## What happens on arrival
1. Dedupe by email / phone / profile URL within the role.
2. Score with reasons (journey 06). PDF text is extracted in the recruiter's browser on first view; DOCX on the server.
3. Applicant gets the "Applied" stage message (email / WhatsApp per settings) and a personal page `/c/<token>` to upload a resume, answer knowledge questions and talk to the hiring team.
4. The hiring desk WhatsApp (`HIRING_WA_ALERT_TO`) gets an alert for every applicant action.
5. Agents can write a candidate brief for the founder (`GET /api/briefs/pending` → `POST /api/candidates/:id/brief`), see AGENT.md.

## Decisions that apply
ADR-0003 (no messaging sourced people without approval), ADR-0004 (scoring ranks, never rejects).

## Agent command
`/collect-applications`
</content>
</invoke>
