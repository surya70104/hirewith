# Features (FEATs)

Every capability has a FEAT id. Shipped features are listed in the catalog below (one line each, with where to find them). Planned and in-progress features get their own file `FEAT-NNN-short-title.md` from [TEMPLATE.md](TEMPLATE.md), written **before** coding, with acceptance criteria and tests. When a planned FEAT ships, set its status to Shipped and add the commit/PR.

## Shipped
| FEAT | Feature | Journey | Where |
|---|---|---|---|
| 001 | Multi-company workspaces, invite codes, one-time invite links, change password | 01 | `/api/register`, `/api/admin/invites` |
| 002 | Plans, pricing page, pay-per-hire billing summary | 01, 09 | `PLANS`, `/pricing`, `/api/admin/summary` |
| 003 | Admin console: plans, invites, access requests, alerts, open a client's workspace | 01 | `public/admin.html`, `/api/admin/*` |
| 004 | Request access → CRM lead (Oka Veera) + WhatsApp alert | 01 | `/api/public/request-access` |
| 005 | Role requirements form, role templates, JD check before publishing | 02 | `/api/roles`, `/api/role-templates`, `/check` |
| 006 | Confidential employer mode (public name everywhere public) | 02, 03 | `form.publicName` |
| 007 | Configurable journey: stages, per-stage email/WhatsApp templates, assignment stage, auto-advance | 02, 05 | `DEFAULT_JOURNEY` |
| 008 | Public apply page with consent, notice period, required resume, knowledge questions; Google Jobs markup | 04 | `/apply/:slug`, `public/apply.html` |
| 009 | Candidate page: resume upload, knowledge answers, questions to the team, guided hiring conversation, self-delete | 04, 05 | `/c/:token`, `public/candidate.html` |
| 010 | Imports: CSV, LinkedIn job-post applicants, agent capture with approval queue and daily cap | 04 | `/import`, `/linkedin-applicants`, `/capture` |
| 011 | Explainable weighted scoring: must-haves, knowledge rubric, domain, experience, nice, location, resume; hard requirements; deal-breakers; verdicts | 06 | `scoreCandidate()` |
| 012 | Foundation roles: knowledge pass mark, maximum-years band | 06 | `knowledgeMin`, `maxYears` |
| 013 | Resume handling: PDF text in browser (pdf.js), DOCX on server, encrypted storage, review workspace with side-by-side compare and saved keywords | 06 | `public/resume-viewer.js` |
| 014 | Messaging: Zoho Mail per company, WhatsApp Cloud API templates, recruiter's own apps with logging, one-click intro message | 05 | `sendMessage()`, `/intro`, `/wa-template` |
| 015 | Hiring desk on WhatsApp: alerts on every applicant action; agent-written candidate briefs; job Q&A | 04, 05 | `alertOwner()`, `/api/briefs/pending` |
| 016 | LinkedIn connection tracker with daily/weekly limits and greeting drafts | 03, 04 | `/api/linkedin/plan`, `/linkedin` |
| 017 | Sourcing searches: own network first, hard-requirement anchored, preferred companies, Google X-ray, portals | 03 | `portalSearches()` |
| 018 | Interviews: scheduling, week calendar, Google Calendar `.ics` feed; work calendar with tasks and suggested work; stale-applicant flag | 07 | `/interviews`, `/api/calendar`, `/ics/:token` |
| 019 | Durability: encrypted GitHub backup and restore, deploy handover, keep-alive | – | ADR-0002 |

## Planned
| FEAT | Feature | Journey | Status |
|---|---|---|---|
| [020](FEAT-020-one-step-onboarding-with-hrms.md) | One-step client onboarding, shared with Whhoohh HRMS | 01 | Proposed |
| [021](FEAT-021-hrms-hire-handover.md) | Hired candidate becomes an HRMS pre-joiner | 09 | Proposed |
| [022](FEAT-022-interviewer-scorecards.md) | Interviewer feedback scorecards | 08 | Proposed |
| [023](FEAT-023-one-click-interview-scheduling.md) | One-click scheduling: Meet event, WhatsApp confirmation, private prep note | 07 | Proposed |
| [024](FEAT-024-channel-post-kit.md) | Channel post kit and posted-where log | 03 | Proposed |
| [025](FEAT-025-whatsapp-conversation-capture.md) | WhatsApp conversation capture into candidate fields | 05 | Proposed |
| [026](FEAT-026-offer-and-acceptance.md) | Offer letter and acceptance tracking | 09 | Proposed |
| [027](FEAT-027-paste-jd-to-role.md) | Fill a new role from a job description | 02 | In progress |
| [028](FEAT-028-office-location-map.md) | Choose the office location on a map | 02 | In progress |
| [029](FEAT-029-linkedin-posting.md) | Publish a job on your LinkedIn profile | 03 | In progress |
