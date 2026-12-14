# Handover checklist

Everything needed to build, run and operate Hirewith is in this repo, except the items below, which are deliberately **not** in git. Before formatting the laptop, confirm each one has a home outside it.

## Secrets (never in git)
| Item | Lives in | Notes |
|---|---|---|
| Render env vars: `HIRING_ADMIN_KEY`, `HIRING_INVITE`, `HIRING_BACKUP_KEY`, `HIRING_BACKUP_TOKEN`, `HIRING_WA_TOKEN`, `HIRING_WA_PHONE_ID`, `HIRING_WA_ALERT_TEMPLATE`, `OAK_VEERA_API_KEY` | Render dashboard → whhoohh-hiring → Environment | Copy `HIRING_BACKUP_KEY` and `HIRING_ADMIN_KEY` into the password manager: without the backup key the encrypted data can't be read |
| Client workspace logins (Levrox, Good To Treat) | Owner's password manager | Were in local `.levrox-credentials.txt` / `.goodtotreat-credentials.txt` (gitignored). Move them, then delete the files |
| GitHub fine-grained token for the backup repo | Render (`HIRING_BACKUP_TOKEN`) + password manager | Contents read/write on `whhoohh/whhoohh-hiring-data` only |
| Zoho Mail refresh tokens | Inside Hirewith company settings (encrypted backup) | Re-connect from Settings if lost |

## Data (never in git)
| Item | Lives in |
|---|---|
| Live database and resumes | Render (in memory/tmp) + encrypted backup repo `whhoohh/whhoohh-hiring-data` |
| Local `data/` | Disposable local dev copy |
| Local `outreach/` (e.g. a WhatsApp send sheet with candidate phone numbers) | Disposable: contains personal data; regenerate from Hirewith if needed, then delete |

## Accounts the business depends on
- LinkedIn: Ravi's profile, Whhoohh [who-ooh] page (company id 112416542). Free job listings managed under Hiring → Manage job posts.
- WhatsApp Business on Ravi's number (linked to WhatsApp Web), plus the Meta WhatsApp Cloud API app for alerts.
- Google account whhoohh@gmail.com (interview calendar, Meet).
- GitHub org `whhoohh`: repos `whhoohh-hiring` (this), `whhoohh-hiring-data` (encrypted data), `whhoohh` (site/platform), `HRMS-whoohhpath` (HRMS).
- Render service `whhoohh-hiring`, domain hirewith.whhoohh.com (DNS at the domain registrar).

## Agent setup on a new machine
1. Clone this repo. Open in Claude Code: it reads `CLAUDE.md`.
2. Slash commands in `.claude/commands/` are available automatically.
3. Recreate the scheduled task from `.claude/scheduled/hirewith-linkedin-connections.md` (weekdays 10:30 IST).
4. Sign in (by hand) to LinkedIn, WhatsApp Web, Google Calendar and Hirewith in the browser the agent will drive.
5. Agent memory is no longer needed for rules: they live in `docs/OPERATING-RULES.md`, ADRs and `docs/clients/`.

## Other local scheduled tasks (not part of Hirewith)
The laptop also runs agent tasks for Whhoohh Social and LinkedIn content (`linkedin-daily-ai-learning`, `linkedin-engagement-triage`, `linkedin-evening-ai-news-post`, `linkedin-growth-review`, `whhoohh-cross-learning`, `whhoohh-onboarding`, `whhoohh-pulse`, `whhoohh-studio-sync`). Their instructions belong in the Whhoohh Social repo; move them there before formatting.

## Status at handover (11 Dec 2026)
- These docs arrive on `main` through the PR from branch `docs/repo-sop-and-journeys`; until it is pushed and merged, they exist only on the machine that made them. Branch `feature/applicant-reminders` is already in main's history and can be deleted.
- Open work: FEAT-020..027 (docs/features). HRMS integration needs the HRMS team's endpoint + service key (ADR-0010 open items).
