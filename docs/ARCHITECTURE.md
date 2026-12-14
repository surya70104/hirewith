# Architecture

## Shape
```mermaid
flowchart LR
  subgraph Browser
    A[Hiring team UI\npublic/index.html] --- B[Admin\npublic/admin.html]
    C[Apply page\n/apply/:slug] --- D[Candidate page\n/c/:token]
  end
  subgraph Render["Render (Docker, free plan)"]
    S[server.js\nNode http, no deps]
    DB[(data/db.json\nin /tmp)]
  end
  GH[(GitHub private repo\nwhhoohh/whhoohh-hiring-data\nAES-256-GCM db.enc + resumes/*.enc)]
  WA[Meta WhatsApp Cloud API\nalerts + templates]
  Z[Zoho Mail API\nper-company email]
  CRM[Oka Veera CRM\nlead intake]
  ICS[Google Calendar\n.ics feed /ics/:token]
  HR[Whhoohh HRMS\nhrms.whhoohh.com\nplanned: FEAT-020/021]
  A & B & C & D --> S
  S <--> DB
  S <-->|restore on boot, push after writes| GH
  S --> WA & Z & CRM
  ICS -.subscribed by.- S
  S -.planned.-> HR
```

## Runtime
- **One process, one file.** `server.js` (~150 KB) holds routing, storage, scoring, messaging and integrations. Pure Node built-ins (`http`, `crypto`, `zlib`, `fs`). No npm dependencies (ADR-0001).
- **Storage.** A single JSON document `data/db.json` loaded in memory and written on change. Collections: `companies, sessions, roles, candidates, messages, runs, invites, activity, accessRequests, planLog, questions, alerts, templates, tasks`.
- **Durability on a free host.** Render's free disk is wiped on sleep. The DB and every resume are encrypted (AES-256-GCM, key from `HIRING_BACKUP_KEY`) and pushed to the private repo `whhoohh/whhoohh-hiring-data`; restored on boot; flushed on SIGTERM (ADR-0002). A GitHub Action pings the site every 14 minutes during Indian working hours to avoid cold starts (`.github/workflows/keepalive.yml`).
- **Tenancy.** Each client company has its own login; every query is filtered by `companyId` (`mine()`). Admin routes need header `X-Admin-Key`. `POST /api/admin/open-as` lets the admin open a client's workspace, logged with a reason.
- **Candidate pages.** Each candidate gets an unguessable token: `/c/<token>` to upload a resume, answer knowledge questions, talk to the hiring team, submit assignments, or delete their data.

## Domain model (simplified)
| Entity | Key fields |
|---|---|
| company | id, name, email, password hash, plan, settings (messaging keys, LinkedIn limits, daily portal cap), apiKey |
| role | id, companyId, title, slug, status, form (description, mustHave, niceToHave, hardRequirements, knowledgeMin, minYears, maxYears, locations, workMode, screeningQuestion, screeningRubric, scoreWeights, preferredCompanies, excludeTerms, assignmentQuestions/Keywords/DueDays, publicName, introTemplate), journey (stages + templates) |
| candidate | id, roleId, name, email, phone, location, years, notice, title, text, resume / resumeUrl / resumeText, answers, knowledge grade, score, reasons, stageId, history[], interviews[], li (LinkedIn state), token, consent, source |
| message | companyId, candidateId, channel (email, whatsapp, portal:*), to, body, status |
| interview | at (UTC), mode (online / in-person), link (Meet), interviewer, notes |
| task | calendar work items for the hiring team (portal search, calls, follow-ups) |

## Scoring (explainable, never auto-reject)
Seven weighted parts out of 100: must-haves, knowledge (graded answers against a rubric), domain (preferred employers, certifications), experience vs minimum, nice-to-haves, location, resume on file. Then: missing hard requirement → capped at 30; knowledge below `knowledgeMin` → capped at 30; more senior than `maxYears` → experience part reduced (0 when 3+ years over); deal-breaker terms → −40; recruiter verdict → fit +10 / not a fit −40. Every adjustment writes a human-readable reason (ADR-0004, ADR-0005).

## Integrations
| System | How | Env / setting |
|---|---|---|
| WhatsApp (Meta Cloud API) | Desk alerts on every applicant action; approved templates outside 24h window | `HIRING_WA_TOKEN`, `HIRING_WA_PHONE_ID`, `HIRING_WA_ALERT_TO`, `HIRING_WA_ALERT_TEMPLATE` |
| WhatsApp (owner's phone, WhatsApp Business Web) | Human conversations with candidates, run by Ravi or an agent in his browser (ADR-0006) | none (browser) |
| Email | Zoho Mail per company (OAuth refresh token) | company settings |
| LinkedIn | Owner's browser only; Hirewith tracks state and enforces limits (ADR-0003) | `PUT /api/linkedin/settings` |
| Google Calendar | `.ics` feed of interviews per company; events with Meet created in the owner's calendar (playbooks/interview-scheduling.md) | `/ics/<token>` |
| Oka Veera CRM | Access requests forwarded as leads | `OAK_VEERA_URL`, `OAK_VEERA_API_KEY` |
| Whhoohh HRMS | Planned: one sign-up for both products, hired candidate becomes a pre-joiner | FEAT-020, FEAT-021 |

## Environment variables
`PORT, HOST, HIRING_BASE_URL, HIRING_DATA, HIRING_INVITE, HIRING_ADMIN_KEY, HIRING_TRUST_PROXY, HIRING_BACKUP_REPO, HIRING_BACKUP_TOKEN, HIRING_BACKUP_KEY, HIRING_BACKUP_DELAY_MS, HIRING_HANDOVER_MS, HIRING_WA_TOKEN, HIRING_WA_PHONE_ID, HIRING_WA_ALERT_TO, HIRING_WA_ALERT_TEMPLATE, HIRING_WA_TEMPLATE_LANG, OAK_VEERA_URL, OAK_VEERA_API_KEY`. Test-only: `HIRING_BACKUP_API, WA_TEST_BASE, ZOHO_TEST_BASE, LI_TEST_WINDOW`.

## Main API (session cookie unless noted)
- Auth: `POST /api/register` (invite code), `/api/login`, `/api/logout`, `/api/password`, `GET /api/me`, `POST /api/apikey` (Bearer key for agents).
- Roles: `GET/POST /api/roles`, `GET/PUT /api/roles/:id` (PUT rescores everyone), `/import`, `/linkedin-applicants`, `/capture`, `/agent`, `/sharekit`, `/portals`, `/questions`, `/check`, `/activity`, `/invite-talk`, `/api/role-templates`.
- Candidates: `/move`, `/message`, `/note`, `/keywords`, `/evidence`, `/intro`, `/greeting`, `/approve-outreach`, `/outreach-sent`, `/linkedin`, `/brief`, `/wa-template`, `PUT /contact`, `GET /resume`, `DELETE`, `POST/PUT /api/candidates/:id/interviews[/:iid]`.
- Work views: `GET /api/calendar`, `/api/interviews`, `/api/outreach`, `/api/outbox`, `/api/linkedin/plan`, `/api/briefs/pending`, `POST /api/tasks`.
- Public: `GET /api/public/role/:slug`, `POST /api/public/apply/:slug`, `/api/public/cand/:token/{resume,knowledge,question,talk}`, `/api/public/request-access`, `/api/public/plans`, `GET /ics/:token`.
- Admin (`X-Admin-Key`): `/api/admin/summary`, `/plan`, `/plan-log`, `/invites`, `/requests`, `/alerts`, `/calendar`, `/open-as`.
</content>
</invoke>
